import {
  createColumnHelper,
  createLocalRowModel,
  ɵsetLocalRowModelQuickFilter,
} from "../packages/core/dist/index.mjs";
import { presentationFor } from "../packages/react/src/quick-filter/source.ts";
import { compileValueFormatters } from "../packages/react/src/value-formatting.ts";
import { check, checkGrowth, verify } from "./bench-quick-filter-reference.mjs";

function fixture({ cells, grouped }) {
  const rows = Array.from({ length: cells / 10 }, (_, id) => ({
    id,
    region: "R" + (id % 4),
    amount: [100, 20, null, 0, 20][id % 5],
    rare: id % 997 === 1,
  }));
  const reads = {
    count: 0,
    denied: 0,
    duplicate: 0,
    seen: new Uint16Array(rows.length),
  };
  const helper = createColumnHelper();
  const columns = [
    helper.accessor("id", { type: "number", aggregate: "count" }),
    helper.accessor("region", { type: "text" }),
    helper.accessor("amount", { type: "number", aggregate: "sum" }),
  ];
  const numberFormat = { style: "currency", currency: "USD" };
  function denied() {
    reads.denied++;
    return "private";
  }
  const schema = [
    { id: "kind", pinned: "left", value: () => "Order" },
    { id: "city", value: (row) => (row.id % 3 ? "Izmir" : "Paris") },
    { id: "name", value: () => "Cafe\u0301" },
    { id: "reference", value: (row) => String(row.id).padStart(8, "0") },
    {
      id: "state",
      value: (row) =>
        grant.generation !== 1 ? denied() : row.id % 2 ? "Open" : "Closed",
    },
    { id: "lot", value: (row) => "Lot " + Math.floor(row.id / 10) },
    { id: "blank", value: (row) => (row.id % 2 ? null : "") },
    { id: "route", value: (row) => "Via " + row.region },
    { id: "amount", type: "number", numberFormat, value: columns[2].accessor },
    // The granted note must use its custom reader. Neither the hidden
    // column nor the displayed column missing from the grant can be read.
    { id: "note", pinned: "right", value: denied },
    { id: "excluded", value: denied },
    { id: "hidden", value: denied },
  ].map((column) => ({ type: "text", ...column, accessor: column.value }));
  for (const { id, value, type } of schema)
    if (id !== "amount") columns.push(helper.accessor(id, value, { type }));
  let notes = true;
  function count(row, i) {
    const mask = 1 << i;
    if (reads.seen[row.id] & mask) reads.duplicate++;
    reads.seen[row.id] |= mask;
    reads.count++;
  }
  const prefix = "A".repeat(2048);
  let grant = {
    coverage: "complete",
    generation: 1,
    columns: schema
      .filter(({ id }) => id !== "excluded")
      .map(({ id }) =>
        id === "note"
          ? {
              id,
              getText({ row }) {
                if (!notes || grant.generation !== 1) reads.denied++;
                count(row, 9);
                return prefix + row.id + (row.rare ? " needle" : " tail");
              },
            }
          : { id, source: "display" },
      ),
  };
  const query = {
    sort: [{ columnId: "id", direction: "desc" }],
    filters: [],
    rowGroups: grouped ? [{ columnId: "region" }] : [],
  };
  const owner = {};
  const model = createLocalRowModel({
    ɵquickFilterOwner: owner,
    rows,
    columns,
    quickFilter: grant,
    query,
  });
  function bind(locale, includeNotes = true) {
    notes = includeNotes;
    const displayed = schema.filter(
      ({ id }) => id !== "hidden" && (notes || id !== "note"),
    );
    const source = presentationFor(
      {
        model,
        grant,
        schema,
        displayed,
        locale,
        formatters: compileValueFormatters(schema, locale),
      },
      locale,
    );
    check(source.invalid, false, "invalid presentation");
    const generation = grant.generation;
    check(
      source.columns.length,
      generation === 2 ? 8 : notes ? 10 : 9,
      "eligible leaves",
    );
    source.columns.forEach((column, i) => {
      const read = column.read;
      if (read)
        column.read = (row) => {
          if (generation !== grant.generation) reads.denied++;
          count(row, i);
          return read(row);
        };
    });
    model.ɵquickFilter.bind(owner, source);
  }
  bind("en-US");
  return {
    rows,
    query,
    reads,
    model,
    bind,
    detach: () => model.ɵquickFilter.detach(owner),
    replaceGrant() {
      // Rows-mode replacement revokes two displayed columns. A fresh
      // presentation may show the note again, but cannot search it.
      grant = {
        coverage: "complete",
        generation: 2,
        columns: grant.columns.filter(
          ({ id }) => id !== "note" && id !== "state",
        ),
      };
      ɵsetLocalRowModelQuickFilter(model, owner, grant);
    },
  };
}

function until(model, condition) {
  const { resolve, reject, promise } = Promise.withResolvers();
  const unsubscribe = model.subscribe(inspect);
  function inspect() {
    const { snapshot, status } = model.getState();
    if (status.kind === "error") reject(status.error);
    else if (condition(snapshot, status)) resolve();
    else return;
    unsubscribe();
  }
  inspect();
  return promise;
}

// Interrupt within one maximum slice of the end of the source scan.
// A candidate that commits earlier must fail the race check immediately.
async function nearEnd(model, transition, size) {
  await until(
    model,
    (_, status) =>
      status.kind !== "rebuilding" || status.completedRows >= size - 256,
  );
  const { status } = model.getState();
  check(status.kind, "rebuilding", "early commit before interruption");
  check(status.transitionId, transition.id, "pending transition");
}

function heap() {
  globalThis.gc();
  return performance.memory.usedJSHeapSize;
}

// Time the real default scheduler's whole callback, including requeue,
// publication and listeners. setQuery also runs a slice before returning.
globalThis.profile = async (input) => {
  const commands = [];
  const denseRetainedBytes = [];
  const postTask = scheduler.postTask;
  // Use original postTask for synthetic input events. Only the model's own
  // scheduled tasks are measured as continuations.
  const nextEvent = () => postTask.call(scheduler, () => {});
  let sample, model, reads, baseline;
  let maxSlice = 0,
    peakBytes = 0,
    cancelled = 0;
  function timed(kind, action) {
    const before = performance.memory.usedJSHeapSize;
    const start = performance.now();
    const result = action();
    const ms = performance.now() - start;
    const after = performance.memory.usedJSHeapSize;
    if (kind !== "resume") {
      commands.push(ms);
      sample.commandMs.push(ms);
    }
    sample.activeMs += ms;
    sample.slices++;
    maxSlice = Math.max(maxSlice, ms);
    const { status } = model.getState();
    if (status.kind === "ready" && kind === "resume") sample.commitMs = ms;
    if (ms > sample.worst.ms || ms > 8) {
      const detail = {
        ms,
        operation: kind,
        slice: sample.slices,
        reads: sample.beforeReset + reads.count,
        heapDelta: after - before,
        ...status,
      };
      if (ms > sample.worst.ms) sample.worst = detail;
      if (ms > 8) sample.overruns.push(detail);
    }
    peakBytes = Math.max(peakBytes, before, after);
    return result;
  }
  scheduler.postTask = (task, options) =>
    postTask.call(
      scheduler,
      () => (sample ? timed("resume", task) : task()),
      options,
    );
  const timeout = Promise.withResolvers();
  const timer = setTimeout(
    () => timeout.reject(Error("Quick filter timeout")),
    300_000,
  );
  try {
    const f = fixture(input);
    ({ model, reads } = f);
    await Promise.race([run(f), timeout.promise]);
    commands.sort((a, b) => a - b);
    return {
      commands: commands.length,
      p95Command: commands[Math.ceil(commands.length * 0.95) - 1],
      maxSlice,
      cancelled,
      baselineBytes: baseline,
      peakBytes,
      retainedBytes: heap() - baseline,
      denseRetainedBytes,
      growthBytes: checkGrowth(denseRetainedBytes),
      denied: reads.denied,
      duplicate: reads.duplicate,
    };
  } finally {
    clearTimeout(timer);
    model?.dispose();
    scheduler.postTask = postTask;
  }
  async function run({ rows, query, bind, detach, replaceGrant }) {
    model.acquireSummaryScopes(["filtered", "all"]);
    await until(model, (s) => s.getSummary("all") && s.getSummary("filtered"));
    const grouped = input.grouped;
    const size = rows.length;
    const all = () => true;
    const none = () => false;
    const rare = (row) => row.rare;
    const typed = (row) => row.id < size / 4 || row.id >= (size * 3) / 4;
    const filters = [
      {
        op: "or",
        children: [
          { columnId: "id", operator: "lt", value: size / 4 },
          {
            op: "and",
            children: [
              { columnId: "id", operator: "gte", value: (size * 3) / 4 },
            ],
          },
        ],
      },
    ];
    const current = () => model.getState().snapshot;
    const discarded = [];
    function reset() {
      check(reads.duplicate, 0, "duplicate reader");
      // The same updated record can be visited by the committed plan and
      // again by a pending plan. Track duplicates within each pass.
      if (sample) sample.beforeReset += reads.count;
      reads.seen.fill(0);
      reads.count = 0;
    }
    async function submit(
      name,
      text,
      matches,
      {
        collapsed = false,
        typedQuery = false,
        launch,
        afterCommit,
        expectedReads,
        delta = 1,
      } = {},
    ) {
      reset();
      const revision = current().revision;
      discarded.push(new WeakRef(current()));

      sample = {
        name,
        commandMs: [],
        beforeReset: 0,
        slices: 0,
        activeMs: 0,
        worst: { ms: -1 },
        overruns: [],
      };
      const ready = until(
        model,
        (s, status) => s.revision > revision && status.kind === "ready",
      );
      let commits = 0;
      const unsubscribe = model.subscribe(() => {
        if (
          model.getState().status.kind === "ready" &&
          current().revision > revision
        )
          commits++;
      });
      const set = (quickFilterText) =>
        timed("setQuery", () =>
          model.setQuery({
            ...query,
            filters: typedQuery ? filters : [],
            quickFilterText,
          }),
        );
      const start = performance.now();
      if (launch) await launch(set);
      else await set(text).finished;
      await ready;
      unsubscribe();
      // A new binding wakes subscribers without publishing a query revision.
      // Measure it separately from the single ready notification for Clear.
      if (afterCommit) {
        await nextEvent();
        afterCommit();
      }
      sample.elapsedMs = performance.now() - start;
      const result = sample;
      sample = undefined;
      check(commits, 1, "ready notifications");
      check(current().revision, revision + delta, "stale commits");
      check(Number.isFinite(result.commitMs), true, "missing commit slice");
      check(reads.denied, 0, "denied reads");
      check(reads.duplicate, 0, "duplicate reads");
      if (expectedReads !== undefined)
        check(reads.count, expectedReads, "display reads");
      if (typedQuery)
        for (const row of rows)
          if (!typed(row)) check(reads.seen[row.id], 0, "typed exclusion");
      result.reads = reads.count + result.beforeReset;
      delete result.beforeReset;
      result.matches = current().matchingRowCount;
      const postScan = reads.count;
      await verify(model, rows, { grouped, matches, collapsed, text });
      check(reads.count, postScan, "post-commit reads");
      result.retainedBytes = heap() - baseline;
      await globalThis.report(result);
      return result.retainedBytes;
    }
    await verify(model, rows, { grouped, matches: all });
    baseline = heap();
    await submit("miss", "private", none, { expectedReads: input.cells });
    await submit("sparse", "needle", rare, { expectedReads: input.cells });
    await submit("dense", "ORDER order", all, { expectedReads: size });
    if (grouped) model.collapseAll();
    await submit(
      "formatted",
      "CAFÉ\u00a0$0.00 café",
      (row) => row.amount === 0,
      { collapsed: grouped },
    );
    if (grouped) {
      model.expandAll();
      await verify(model, rows, {
        grouped,
        matches: (row) => row.amount === 0,
        text: "CAFÉ\u00a0$0.00 café",
      });
    }
    await submit("long", "tail", (row) => !row.rare, {
      expectedReads: input.cells,
    });
    await submit("locale-en", "ı", none);
    await submit("locale-tr", "ı", (row) => !!(row.id % 3), {
      launch: () => timed("bind", () => bind("tr")),
    });
    await submit("revision", "needle", rare, {
      delta: 2,
      async launch(set) {
        const transition = set("needle");
        await nearEnd(model, transition, size);
        // Replay an already visited record against both old and new predicates.
        reset();
        timed("update", () =>
          model.applyTransaction({
            update: [{ id: 1, changes: { rare: false, amount: 30 } }],
          }),
        );
        reset();
        rows[1] = { ...rows[1], rare: false, amount: 30 };
        await transition.finished;
      },
    });
    await submit("access", "tail", none, {
      async launch(set) {
        const pending = set("tail");
        await nextEvent();
        timed("detach", detach);
        check(current().matchingRowCount, undefined, "revoked membership");
        await superseded(pending);
        const retired = reads.count;
        await nextEvent();
        check(reads.count, retired, "reader after detach");
        reset();
        timed("bind", () => bind("en-US", false));
      },
    });
    await submit("generation", undefined, all, {
      async launch(set) {
        const retired = model.ɵquickFilter;
        const pending = set("CAFÉ");
        await nextEvent();
        reset();
        timed("replaceGrant", replaceGrant);
        check(model.ɵquickFilter.grant.generation, 2, "new grant");
        check(model.getState().status.kind, "rebuilding", "pending Clear");
        check(current().matchingRowCount, undefined, "withheld membership");
        check(current().getSummary("filtered"), undefined, "withheld summary");
        check(
          retired.requestedQuery.quickFilterText,
          undefined,
          "retired text",
        );
        check(
          model.ɵquickFilter.requestedQuery.quickFilterText,
          undefined,
          "inherited text",
        );
        check(current().query.quickFilterText, undefined, "inherited result");
        await superseded(pending);
      },
      afterCommit() {
        // Only a committed schema can certify readers for a different grant.
        check(reads.count, 0, "reads before binding the replacement");
        check(current().query.quickFilterText, undefined, "Clear result");
        timed("bind", () => bind("en-US"));
        check(
          model.ɵquickFilter.requestedQuery.quickFilterText,
          undefined,
          "text after rebinding",
        );
      },
      expectedReads: 0,
    });
    for (const [cycle, text] of ["order", "ORDER", "order ORDER"].entries()) {
      const retained = await submit("rapid-" + (cycle + 1), text, all, {
        async launch(set) {
          let previous;
          for (let i = 0; i < 8; i++) {
            if (previous) {
              await nextEvent();
              reset();
            }
            const next = set(i % 2 ? "Open " + (cycle * 8 + i) : "Order");
            if (previous) await superseded(previous);
            previous = next;
          }
          await nearEnd(model, previous, size);
          reset();
          const last = set(text);
          await superseded(previous);
          await last.finished;
        },
        expectedReads: size,
      });
      denseRetainedBytes.push(retained);
    }
    await submit("typed", "$20.00", (row) => typed(row) && row.amount === 20, {
      typedQuery: true,
      expectedReads: (size / 2) * 8,
    });
    await submit("clear", undefined, typed, {
      typedQuery: true,
      expectedReads: 0,
    });
    await nextEvent();
    heap();
    check(
      discarded.filter((ref) => ref.deref()).length,
      0,
      "retained replaced snapshots",
    );
  }
  async function superseded(transition) {
    check(
      await transition.finished.then(
        () => "committed",
        (error) => error.reason,
      ),
      "superseded",
      "cancellation",
    );
    cancelled++;
  }
};
