import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import {
  publicationTurn,
  recordPublicationCallback,
  preparationSamples,
  publicationGate,
} from "../publication-probe-accounting.mjs";
test("preparation after a small commit remains subject to the maximum slice gate", () => {
  const turn = publicationTurn("Timeout");
  recordPublicationCallback(turn, 1, 1);
  recordPublicationCallback(turn, 9);
  assert.equal(turn.processingMs, 10);
  assert.equal(turn.commitMs, 1);
  assert.equal(turn.preparationMs, 9);
  assert.deepEqual(preparationSamples([turn]), [9]);
  assert.equal(publicationGate([1], preparationSamples([turn])).pass, false);
});
test("a slow isolated commit is governed by commit p95, not a maximum callback rule", () => {
  const turns = Array.from({ length: 100 }, (_, i) => {
    const turn = publicationTurn("Timeout");
    recordPublicationCallback(turn, i === 0 ? 12 : 1, i === 0 ? 12 : 1);
    return turn;
  });
  const gate = publicationGate(
    turns.map((turn) => turn.commitMs),
    preparationSamples(turns),
    turns.map((turn) => turn.processingMs),
  );
  assert.equal(gate.row_model_commit_p95_ms, 1);
  assert.equal(gate.rebuild_slice_max_ms, 0);
  assert.equal(gate.pass, true);
});
test("preparation before and after multiple commits accumulates until a real task boundary", () => {
  const turn = publicationTurn("Timeout");
  recordPublicationCallback(turn, 3);
  recordPublicationCallback(turn, 2, 1);
  recordPublicationCallback(turn, 1, 1);
  recordPublicationCallback(turn, 5);
  assert.deepEqual(preparationSamples([turn]), [9]);
  assert.equal(turn.processingMs, 11);
  assert.equal(turn.commits, 2);
});
test("only the measured commit portion of its callback is excluded", () => {
  const turn = publicationTurn("Timeout");
  recordPublicationCallback(turn, 7, 2);
  assert.deepEqual(preparationSamples([turn]), [5]);
  assert.throws(() => recordPublicationCallback(turn, 1, 2), RangeError);
});

test("complete commit-turn p95 remains a conservative gate alongside phase bounds", () => {
  const turn = publicationTurn("Timeout");
  recordPublicationCallback(turn, 6, 6);
  recordPublicationCallback(turn, 6);
  const gate = publicationGate([6], preparationSamples([turn]), [
    turn.processingMs,
  ]);
  assert.equal(gate.row_model_commit_p95_ms, 12);
  assert.equal(gate.rebuild_slice_max_ms, 6);
  assert.equal(gate.pass, false);
});

function runSeries(args, { runs = 3, slowBlock, incomplete = false } = {}) {
  // Exercise the real CLI and pooling logic without running the timing probe.
  const stub = `
    import childProcess from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    let index = 0;
    childProcess.spawnSync = (_, args, { env }) => {
      const blockSize = Number(env.REMOTE_BLOCK_SIZE);
      const slow = blockSize === ${slowBlock};
      const measurementSamples = {
        admissionCommitMs: [1],
        preparationMs: [slow && blockSize === 1000 ? 9 : 8],
        commitTurnMs: [1],
        expansionNearCapacityMs: [1],
        toggleMs: [slow && blockSize === 100 ? 9 : 8],
      };
      if (${incomplete} && index++ === 0) measurementSamples.toggleMs = [];
      return { status: 0, stdout: JSON.stringify({ blockSize, measurementSamples }) };
    };
    syncBuiltinESMExports();
  `;
  return spawnSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(stub)}`,
      resolve(import.meta.dirname, "../probe-remote-publication-series.mjs"),
      ...args,
    ],
    {
      encoding: "utf8",
      env: { ...process.env, REMOTE_PROBE_RUNS: String(runs) },
    },
  );
}

test("series --check passes both block sizes at budget without certifying host conditions", () => {
  const result = runSeries(["--check"]);
  assert.equal(result.status, 0, result.stderr);
  const { groups, quietHostCertified } = JSON.parse(result.stdout);
  assert.equal(quietHostCertified, false);
  assert.deepEqual(
    groups.map((g) => [g.blockSize, g.runs.length]),
    [
      [1000, 3],
      [100, 3],
    ],
  );
});

for (const slowBlock of [1000, 100]) {
  test(`series --check retains both groups on a ${slowBlock}-row budget failure`, () => {
    const result = runSeries(["--check"], { slowBlock });
    const { groups } = JSON.parse(result.stdout);
    assert.equal(groups.length, 2);
    for (const group of groups)
      assert.equal(group.observedGate.pass, group.blockSize !== slowBlock);
    assert.equal(result.status, 1);
  });
}

test("diagnostic series still allows custom counts and exits zero over budget", () => {
  const result = runSeries([], { runs: 1, slowBlock: 100 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).groups[1].observedGate.pass, false);
});

test("series rejects unknown flags and nonstandard check counts before measuring", () => {
  for (const result of [
    runSeries(["--chek"]),
    runSeries(["--check"], { runs: 2 }),
  ]) {
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
});

test("series --check rejects a missing sample category in one of six runs", () => {
  const result = runSeries(["--check"], { incomplete: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /toggleMs/);
});
