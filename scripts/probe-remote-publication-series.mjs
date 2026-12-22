import { publicationGate } from "./publication-probe-accounting.mjs";
// Independent full-residency repetitions, serially on the same host.
// Run: node scripts/probe-remote-publication-series.mjs [--check] > result.json
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
const check = args.length === 1 && args[0] === "--check";
if (args.length && !check)
  throw new Error(
    "Usage: node scripts/probe-remote-publication-series.mjs [--check]",
  );
const count = Number(process.env.REMOTE_PROBE_RUNS ?? 3);
if (check && count !== 3)
  throw new RangeError("--check requires REMOTE_PROBE_RUNS=3");
if (!Number.isSafeInteger(count) || count < 1 || count > 20)
  throw new RangeError("Expected 1–20 probe runs");
const sampleKeys = [
  "admissionCommitMs",
  "commitTurnMs",
  "preparationMs",
  "expansionNearCapacityMs",
  "toggleMs",
];
const groups = [];
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50: sorted[Math.floor(sorted.length / 2)],
    p95: sorted[Math.floor(sorted.length * 0.95)],
    max: sorted.at(-1),
  };
};
for (const blockSize of [1000, 100]) {
  const runs = [];
  for (let index = 0; index < count; index++) {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/probe-remote-publication-performance.mjs"],
      {
        env: { ...process.env, REMOTE_BLOCK_SIZE: String(blockSize) },
        encoding: "utf8",
        maxBuffer: 2 * 1024 * 1024,
      },
    );
    if (result.status !== 0)
      throw new Error(result.stderr || `Probe exit ${result.status}`);
    const run = JSON.parse(result.stdout);
    if (check) {
      if (run.blockSize !== blockSize)
        throw new Error(`Expected a ${blockSize}-row probe`);
      for (const key of sampleKeys) {
        const samples = run.measurementSamples?.[key];
        if (
          !Array.isArray(samples) ||
          !samples.length ||
          !samples.every((ms) => Number.isFinite(ms) && ms >= 0)
        )
          throw new Error(
            `Invalid ${key} for block ${blockSize}, run ${index + 1}`,
          );
      }
    }
    runs.push(run);
  }
  const commit = stats(
    runs.flatMap((run) => run.measurementSamples.commitTurnMs),
  );
  const expansion = stats(
    runs.flatMap((run) => run.measurementSamples.expansionNearCapacityMs),
  );
  const toggle = stats(runs.flatMap((run) => run.measurementSamples.toggleMs));
  const admissionSamples = runs.flatMap(
    (run) => run.measurementSamples.admissionCommitMs,
  );
  const observedGate = publicationGate(
    admissionSamples,
    runs.flatMap((run) => run.measurementSamples.preparationMs),
    runs.flatMap((run) => run.measurementSamples.commitTurnMs),
  );
  observedGate.row_model_commit_p95_ms = Math.max(
    observedGate.row_model_commit_p95_ms,
    expansion.p95,
    toggle.p95,
  );
  observedGate.pass =
    observedGate.row_model_commit_p95_ms <= 8 &&
    observedGate.rebuild_slice_max_ms <= 8;
  groups.push({
    blockSize,
    independentRuns: count,
    admissionCommit: stats(
      runs.flatMap((run) => run.measurementSamples.admissionCommitMs),
    ),
    commitTurn: commit,
    expansionNearCapacity: expansion,
    toggle,
    observedGate,
    runs,
  });
}
console.log(
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      quietHostCertified: false,
      note: "Diagnostic repetitions; quiet-host certification requires independently established host conditions. Commit maxima and all-turn maxima are retained without replacing the approved p95 commit rule.",
      groups,
    },
    null,
    2,
  ),
);
if (check && groups.some((group) => !group.observedGate.pass))
  process.exitCode = 1;
