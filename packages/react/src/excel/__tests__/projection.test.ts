import type { CreateLocalRowModelOptions } from "@pretable-internal/row-model";
import {
  createColumnHelper,
  createLocalRowModel,
  mergeColumnAggregateOverrides,
  numberFormats,
  type PretablePivotMeasure,
  type PretablePivotScopeSnapshot,
} from "@pretable/core";
import { expect, test, vi } from "vitest";
import { previewSheet, projectSheet } from "../projection";
import type { ExcelScopeSnapshot, ExcelSource } from "../types";

interface Order {
  id: number;
  region: string;
  quarter: string;
  amount: number | null;
  active: boolean;
}
const helper = createColumnHelper<Order>();
const columns = [
  helper.accessor("region", { type: "text", header: "Region" }),
  helper.accessor("quarter", { type: "text", header: "Quarter" }),
  helper.accessor("amount", {
    type: "number",
    header: "Amount",
    aggregate: "sum",
    numberFormat: { style: "currency", currency: "USD" },
  }),
  helper.accessor("active", { type: "boolean", header: "Active" }),
] as const;
const rows: Order[] = [100, 20, 20, 20, null].map((amount, id) => ({
  id,
  amount,
  region: "West",
  quarter: id ? "Q2" : "Q1",
  active: true,
}));
const measures = [
  { kind: "count" },
  { kind: "avg", field: "amount" },
  { kind: "max", field: "amount" },
  { kind: "sum", field: "amount" },
] as const;
const fields = columns.map((c) => c.id);
const grant: ExcelScopeSnapshot = {
  sourceId: "orders",
  generation: 1,
  coverage: "complete",
  views: ["table", "pivot"],
  fields,
  measures,
  summaries: ["filtered", "all"],
};
const authority: PretablePivotScopeSnapshot = {
  sourceId: "orders",
  generation: 2,
  coverage: "complete",
  pivotFields: fields,
  canInspect: true,
  detailFields: ["amount"],
};

// Use the internal scheduler controls only for these tiny model fixtures.
// Wall-clock preemption must not decide whether acquisition yields.
function fixtureTiming(
  transitionMaxUnitsPerSlice?: number,
): Pick<
  CreateLocalRowModelOptions<typeof columns, number>,
  "transitionClock" | "transitionMaxUnitsPerSlice"
> {
  return { transitionClock: () => 0, transitionMaxUnitsPerSlice };
}

function table(
  data = rows,
  grouped = false,
  aggregateFilteredRows = false,
  transitionMaxUnitsPerSlice?: number,
) {
  const model = createLocalRowModel({
    columns,
    rows: data,
    ...fixtureTiming(transitionMaxUnitsPerSlice),
    aggregateFilteredRows,
    initialExpansion: { kind: "expanded" },
    query: {
      filters: [
        {
          op: "and",
          children: [
            { columnId: "active", operator: "isAnyOf", value: [true] },
          ],
        },
      ],
      sort: [{ columnId: "amount", direction: "asc" }],
      rowGroups: grouped ? [{ columnId: "region" }] : [],
    },
  });
  return {
    model,
    sourceId: "orders",
    columns,
    layout: [
      { id: "quarter" },
      { id: "amount", pinned: "left" },
      { id: "region", hidden: true },
      { id: "active", hidden: true },
    ],
    view: "table",
    mode: "rows",
    aggregateFilteredRows,
    complete: true,
    busy: false,
  } as const satisfies ExcelSource<Order>;
}
async function pivot(n: number, data = rows) {
  const source = table(data);
  const session = source.model.createPivot!({
    getSnapshot: () => authority,
    subscribe: () => () => {},
  });
  const dimensions = { rows: "region", columns: "quarter" };
  const report = await (
    n === 1
      ? session.build({ ...dimensions, measure: measures[1] })
      : session.buildMulti({
          ...dimensions,
          measures:
            n === 2
              ? [measures[0], measures[1]]
              : n === 3
                ? [measures[0], measures[1], measures[2]]
                : measures,
        })
  ).finished;
  if (report.status !== "ready") throw Error(report.reason);
  return { ...source, view: "pivot", report, authority } as const;
}
test("G3 and G4 store the independently computed average, including a missing amount in count only", async () => {
  for (const data of [rows.slice(0, 4), rows]) {
    const sheet = projectSheet(await pivot(2, data), grant);
    expect(sheet.layout).toMatchObject({
      rows: 4,
      columns: 7,
      headerRows: 2,
      totalColumns: 2,
      totalRows: 1,
    });
    for (const row of [2, 3]) {
      expect(sheet.cell(row, 3)).toMatchObject({ value: data.length - 1 });
      expect(sheet.cell(row, 4)).toMatchObject({ value: 20 });
      expect(sheet.cell(row, 6)).toMatchObject({
        kind: "number",
        value: 40,
        format: { kind: "currency", currency: "USD" },
        margin: true,
      });
    }
  }
});
test.each([1, 2, 3, 4])(
  "keeps %i applied measures, quoted axes, missing cells and both margins",
  async (n) => {
    const data = [
      ...rows,
      { ...rows[0]!, id: 6, quarter: "Total", region: "", amount: 0 },
      { ...rows[0]!, id: 7, quarter: "Total", region: "East", amount: null },
    ];
    const sheet = projectSheet(await pivot(n, data), grant);
    const tier = n === 1 ? 1 : 2;
    expect(sheet.layout).toMatchObject({
      columns: 1 + 4 * n,
      headerRows: tier,
      totalColumns: n,
    });
    expect(sheet.cell(0, 1 + 2 * n)).toMatchObject({ value: '"Total"' });
    expect(sheet.cell(0, 0)).toMatchObject({
      value: n === 1 ? "Region · Average Amount" : "Quarter",
    });
    expect(sheet.cell(tier, 1 + 2 * n).kind).toBe("blank");
    expect(sheet.cell(tier + 1, 3 * n)).toMatchObject({ value: 0 });
    expect(sheet.cell(tier + 2, 3 * n)).toMatchObject({
      value: "No numeric values",
    });
    const preview = previewSheet(sheet);
    expect(preview.columns).toHaveLength(Math.min(8, sheet.layout.columns));
    expect(preview.columns.slice(-n)).toEqual(
      Array.from({ length: n }, (_, i) => 1 + 3 * n + i),
    );
    expect(preview.omittedColumns).toBe(Math.max(0, sheet.layout.columns - 8));
  },
);
test("requires current pivot authority and exact measure grants even on a hidden field", async () => {
  const source = await pivot(2);
  for (const allowed of [
    [measures[1]],
    [measures[0]],
    [{ kind: "count" }, { kind: "sum", field: "amount" }],
  ] as PretablePivotMeasure[][]) {
    expect(() => projectSheet(source, { ...grant, measures: allowed })).toThrow(
      "denied",
    );
  }
  expect(() =>
    projectSheet(
      {
        ...source,
        authority: { ...authority, pivotFields: ["region", "quarter"] },
      },
      grant,
    ),
  ).toThrow("denied");
  expect(() =>
    projectSheet(
      { ...source, authority: { ...authority, sourceId: "other" } },
      grant,
    ),
  ).toThrow("denied");
  source.model.dispose();
  expect(() => projectSheet(source, grant)).toThrow();
});
test("denies visible, filtered and sorted fields before row reads, including computed dependencies", () => {
  const source = table();
  const snapshot = source.model.getState().snapshot;
  const rowAt = vi.fn(snapshot.rowAt);
  const model = {
    ...source.model,
    getState: () => ({
      status: { kind: "ready" },
      snapshot: { ...snapshot, rowAt },
    }),
  };
  for (const missing of ["active", "quarter", "amount"]) {
    expect(() =>
      projectSheet(
        { ...source, model },
        { ...grant, fields: fields.filter((id) => id !== missing) },
      ),
    ).toThrow("denied");
  }
  const computed = helper.accessor("profit", (r) => r.amount, {
    type: "number",
  });
  const extended = {
    ...source,
    model: createLocalRowModel({
      columns: [...columns, computed] as const,
      rows,
    }),
    columns: [...columns, computed],
    layout: [{ id: "profit" }],
  };
  const approved = { ...grant, fields: [...fields, "profit"] };
  expect(() => projectSheet(extended, approved)).toThrow("denied");
  expect(() =>
    projectSheet(extended, { ...approved, computed: { profit: ["cost"] } }),
  ).toThrow("denied");
  expect(rowAt).not.toHaveBeenCalled();
  expect(
    projectSheet(extended, { ...approved, computed: { profit: ["amount"] } })
      .layout.columns,
  ).toBe(1);
});
test("fails closed for source, view, coverage and transition mismatches", () => {
  const source = table();
  for (const invalid of [
    { views: [] },
    { coverage: "partial" as const },
    { sourceId: "other" },
    { generation: -1 },
  ])
    expect(() => projectSheet(source, { ...grant, ...invalid })).toThrow();
  expect(() => projectSheet({ ...source, complete: false }, grant)).toThrow(
    "unavailable",
  );
  expect(() => projectSheet({ ...source, busy: true }, grant)).toThrow("busy");
});
test("blocks review until both requested summary scopes have committed", async () => {
  const source = {
    ...table([...rows, { ...rows[0]!, id: 8, active: false }], true, false, 1),
    summaries: {
      filtered: { authority: "engine" },
      all: { authority: "engine" },
    },
  } as const;
  const release = source.model.acquireSummaryScopes!(["filtered", "all"]);
  try {
    expect(() => projectSheet(source, grant)).toThrow("unavailable");
    await vi.waitFor(() => {
      const { snapshot } = source.model.getState();
      expect(snapshot.getSummary?.("filtered")).toBeDefined();
      expect(snapshot.getSummary?.("all")).toBeDefined();
    });
    const sheet = projectSheet(source, grant);
    expect([...sheet.validate()]).toHaveLength(6);
    expect(sheet.cell(sheet.layout.rows - 2, 1)).toMatchObject({ value: 160 });
    expect(sheet.cell(sheet.layout.rows - 1, 1)).toMatchObject({ value: 260 });
  } finally {
    release();
    source.model.dispose();
  }
});

test("uses pinned, folded layout, absolute model order, scope and distinct engine totals", () => {
  const source = table([...rows, { ...rows[0]!, id: 8, active: false }], true);
  source.model.acquireSummaryScopes!(["all", "filtered"]);
  const sheet = projectSheet(
    {
      ...source,
      paths: new Map([["amount", [{ header: "Sales" }]]]),
      summaries: {
        filtered: { authority: "engine" },
        all: { authority: "engine" },
      },
    },
    grant,
  );
  expect([...sheet.validate()]).toHaveLength(6);
  expect(sheet.records).toBe(5);
  expect(sheet.allInput).toBe(true);
  expect(sheet.layout).toMatchObject({
    headerRows: 2,
    columns: 3,
    rows: 10,
    totalRows: 2,
  });
  expect(sheet.cell(0, 1)).toMatchObject({ value: "Sales" });
  expect(sheet.cell(1, 1)).toMatchObject({ value: "Amount" });
  expect(sheet.cell(0, 2)).toMatchObject({ value: "Quarter" });
  expect(sheet.cell(2, 0)).toMatchObject({ value: "Region · West" });
  expect(sheet.cell(2, 1)).toMatchObject({ value: 160 });
  expect(sheet.cell(3, 0)).toMatchObject({ value: "Record" });
  expect(sheet.cell(3, 1)).toMatchObject({
    value: source.model.getState().snapshot.firstDataRow()!.row.amount,
  });
  expect(sheet.cell(8, 1)).toMatchObject({ value: 160 });
  expect(sheet.cell(9, 1)).toMatchObject({ value: 260 });
  expect(sheet.cell(8, 0)).not.toEqual(sheet.cell(9, 0));
  const preview = previewSheet(sheet);
  expect(preview.rows).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 9]);
  expect(preview.omittedRows).toBe(1);
});
test("blocks collapsed groups outside the sample and unknown or all-input group policy even with all summary grants", () => {
  const source = table([...rows, { ...rows[0]!, id: 8, region: "Zulu" }], true);
  const explicit = { ...source, mode: "model" as const };
  const revision = source.model.getState().snapshot.revision;
  expect(() => projectSheet(table(rows, true, true), grant)).toThrow(
    "group-scope",
  );
  expect(() => projectSheet(explicit, grant)).toThrow("group-scope");
  expect(() =>
    projectSheet(explicit, {
      ...grant,
      groups: { revision: revision + 1, aggregateFilteredRows: false },
    }),
  ).toThrow("group-scope");
  expect(() =>
    projectSheet(explicit, {
      ...grant,
      groups: { revision, aggregateFilteredRows: false },
    }),
  ).not.toThrow();
  const last = source.model.getState().snapshot.rowAt(6);
  if (last?.kind !== "group") throw Error("expected a group beyond the sample");
  source.model.setGroupExpanded(last.groupId, false);
  expect(() => [...projectSheet(source, grant).validate()]).toThrow(
    "collapsed",
  );
});
test("rejects missing, partial, denied and server summaries", () => {
  const source = table();
  const engine = {
    ...source,
    summaries: { all: { authority: "engine" as const } },
  };
  expect(() => projectSheet(engine, grant)).toThrow("unavailable");
  source.model.acquireSummaryScopes!(["all"]);
  expect(() =>
    projectSheet(engine, { ...grant, summaries: ["filtered"] }),
  ).toThrow("denied");
  expect(() =>
    projectSheet(
      {
        ...source,
        summaries: { all: { authority: "engine", completeness: "partial" } },
      },
      grant,
    ),
  ).toThrow("unavailable");
  expect(() =>
    projectSheet(
      {
        ...source,
        summaries: {
          all: {
            authority: "server",
            requestKey: "x",
            aggregateDefinitionKey: "x",
            result: { state: "loading" },
          },
        },
      },
      grant,
    ),
  ).toThrow("unavailable");
});
test("allows a header-only table, rejects no columns and empty pivot", async () => {
  expect(projectSheet(table([]), grant).layout.rows).toBe(1);
  expect(() => projectSheet({ ...table(), layout: [] }, grant)).toThrow(
    "unavailable",
  );
  const empty = await pivot(1, []);
  expect(() => projectSheet(empty, grant)).toThrow("unavailable");
});

test("checks worksheet and rectangle limits before any row walk", () => {
  const source = table();
  const snapshot = source.model.getState().snapshot;
  const rowAt = vi.fn(snapshot.rowAt);
  function sized(height: number, width: number) {
    const leaves = Array.from({ length: width }, (_, i) => ({
      id: "x" + i,
      accessorKey: "x" + i,
      accessor: () => 1,
      header: "Value",
    }));
    const model = {
      ...source.model,
      ɵcolumnSources: () =>
        new Map([...columns, ...leaves].map((c) => [c.id, { direct: true }])),
      getState: () => ({
        status: { kind: "ready" },
        snapshot: { ...snapshot, rowAt, visibleRowCount: height - 1 },
      }),
    };
    return projectSheet(
      { ...source, columns: [...columns, ...leaves], layout: leaves, model },
      { ...grant, fields: [...fields, ...leaves.map((c) => c.id)] },
    );
  }
  expect(sized(100000, 12).layout.rows).toBe(100000);
  expect(sized(1, 512).layout.columns).toBe(512);
  expect(() => sized(100001, 1)).toThrow("too-large");
  expect(() => sized(100000, 13)).toThrow("too-large");
  expect(() => sized(1, 513)).toThrow("too-large");
  expect(rowAt).not.toHaveBeenCalled();
});

test("guards host reads and does not leak a thrown accessor", () => {
  const source = table();
  let revoked = false;
  const read = vi.fn(() => {
    revoked = true;
    return "private";
  });
  const all = [
    ...columns,
    helper.accessor("computed", read, { type: "text" }),
  ] as const;
  const extended = {
    ...source,
    model: createLocalRowModel({ columns: all, rows }),
    columns: all,
    layout: [{ id: "computed" }],
  };
  const approved = {
    ...grant,
    fields: [...fields, "computed"],
    computed: { computed: [] },
  };
  const sheet = projectSheet(extended, approved, {}, () => {
    if (revoked) throw Error("stale");
  });
  expect(() => previewSheet(sheet)).toThrow("stale");
  expect(read).toHaveBeenCalledTimes(1);
  read.mockImplementation(() => {
    throw Error("private");
  });
  expect(() => previewSheet(projectSheet(extended, approved))).toThrow(
    /^value$/,
  );
});

test("rejects unknown addresses and preserves full localized axes", async () => {
  const name = "全".repeat(100);
  const source = await pivot(2, [{ ...rows[0]!, region: name }]);
  const sheet = projectSheet(
    {
      ...source,
      pivotMessages: {
        countRecords: "Anzahl",
        total: "Gesamt",
        all: () => "Alle",
      },
    },
    grant,
    { pivotSheet: "Bericht" },
  );
  expect(sheet.layout.name).toBe("Bericht");
  expect(sheet.cell(1, 1)).toMatchObject({ value: "Anzahl" });
  expect(sheet.cell(0, 3)).toMatchObject({ value: "Gesamt" });
  expect(sheet.cell(2, 0)).toMatchObject({ value: name });
  expect(sheet.cell(3, 0)).toMatchObject({ value: "Alle" });
  const partial = projectSheet(
    { ...source, report: { ...source.report, lookup: () => undefined } },
    grant,
  );
  expect(() => partial.cell(2, 1)).toThrow("stale");
  source.model.dispose();
  expect(() => sheet.cell(2, 0)).toThrow("stale");
});

test("disambiguates repeated headers and fills missing labels without calling formatters", () => {
  const source = table();
  const format = vi.fn(() => "_masked_");
  const sheet = projectSheet(
    {
      ...source,
      layout: [{ id: "region" }, { id: "quarter" }, { id: "amount" }],
      columns: columns.map((c) => ({
        ...c,
        format,
        header: c.id === "region" ? "" : "Total",
      })),
    },
    grant,
  );
  expect(previewSheet(sheet).cells[0]).toEqual(
    ["Column 1", "Total", "Total (2)"].map((value) => ({
      kind: "text",
      value,
    })),
  );
  expect(format).not.toHaveBeenCalled();
});

test("grouped samples require the whole validation walk and effective counts have separate authority", async () => {
  const source = table(rows, true);
  const sheet = projectSheet(source, grant);
  const walk = sheet.validate();
  walk.next();
  expect(() => previewSheet(sheet)).toThrow("busy");
  await source.model.setDerivations(
    mergeColumnAggregateOverrides(columns, { amount: "count" }),
  ).finished;
  expect(() => projectSheet(source, { ...grant, measures: [] })).toThrow(
    "denied",
  );
});

test("distinguishes unsupported display formats and explicit fixed styles", () => {
  const source = table();
  const styled = {
    ...source,
    columns: columns.map((c) => ({
      ...c,
      numberFormat: { notation: "compact" as const },
    })),
  };
  const sample = previewSheet(projectSheet(styled, grant));
  expect(sample.notices.format).toBeGreaterThan(0);
  const approved = projectSheet(styled, {
    ...grant,
    formats: { amount: { kind: "percent", digits: 1 } },
  });
  expect(approved.cell(1, 0)).toMatchObject({
    kind: "number",
    value: 20,
    format: { kind: "percent", digits: 1 },
  });
  expect(() =>
    projectSheet(source, {
      ...grant,
      formats: { amount: { kind: "currency", currency: "USD;", digits: 1 } },
    }),
  ).toThrow("value");
  expect(() =>
    projectSheet(source, {
      ...grant,
      formats: { amount: { kind: "decimal", digits: 7 } },
    }),
  ).toThrow("value");
});

test("rejects unsafe numeric group keys", () => {
  const source = table(rows, true);
  const snapshot = source.model.getState().snapshot;
  const first = snapshot.rowAt(0);
  if (first?.kind !== "group") throw Error("expected group");
  const model = {
    ...source.model,
    getState: () => ({
      status: { kind: "ready" },
      snapshot: {
        ...snapshot,
        rowAt: () => ({ ...first, value: Number.MAX_SAFE_INTEGER + 1 }),
      },
    }),
  };
  const sheet = projectSheet({ ...source, model }, grant);
  expect([...sheet.validate()]).toHaveLength(snapshot.visibleRowCount);
  expect(() => sheet.cell(1, 0)).toThrow("unsafe-number");
});

test("uses localized distinct summary scopes when custom captions collide", () => {
  const source = table();
  source.model.acquireSummaryScopes!(["filtered", "all"]);
  const same = { authority: "engine", label: "Total" } as const;
  const sheet = projectSheet(
    { ...source, summaries: { all: same, filtered: same } },
    grant,
    { all: "Alle", filtered: "Treffer" },
  );
  expect(sheet.cell(6, 0)).toMatchObject({ value: "Treffer" });
  expect(sheet.cell(7, 0)).toMatchObject({ value: "Alle" });
  const single = projectSheet({ ...source, summaries: { all: same } }, grant, {
    all: "Alle",
  });
  expect(single.cell(6, 0)).toMatchObject({ value: "Total" });
});

test("refuses unverified explicit group policy and processing defaults", () => {
  const source = table(rows, true);
  const revision = source.model.getState().snapshot.revision;
  const explicit = { ...source, mode: "model" as const };
  expect(() =>
    projectSheet(explicit, {
      ...grant,
      groups: { revision, aggregateFilteredRows: null as never },
    }),
  ).toThrow("group-scope");
  expect(() =>
    projectSheet(
      { ...source, model: { getState: source.model.getState } },
      grant,
    ),
  ).toThrow("unavailable");
});

test("a copied accessorKey cannot approve a replaced reader", () => {
  const source = table();
  const accessor = vi.fn((row: Order) => row.id);
  const replaced = { ...columns[2], accessor };
  const unsafe = [columns[0], columns[1], replaced, columns[3]] as const;
  const model = createLocalRowModel({ columns: unsafe, rows });
  // Constructing an aggregated model reads every contributing value.
  accessor.mockClear();
  expect(() =>
    projectSheet({ ...source, columns: unsafe, model }, grant),
  ).toThrow("denied");
  expect(() => projectSheet({ ...source, columns: unsafe }, grant)).toThrow(
    "denied",
  );
  expect(accessor).not.toHaveBeenCalled();
});

test("uses committed count grants and format after explicit derivations replace sum", async () => {
  const source = table();
  await source.model.setDerivations(
    mergeColumnAggregateOverrides(columns, { amount: "count" }),
  ).finished;
  source.model.acquireSummaryScopes!(["all"]);
  const explicit = {
    ...source,
    mode: "model",
    summaries: { all: { authority: "engine" } },
  } as const;
  expect(() => projectSheet(explicit, { ...grant, measures: [] })).toThrow(
    "denied",
  );
  expect(projectSheet(explicit, grant).cell(6, 1)).toMatchObject({
    kind: "number",
    format: { kind: "integer" },
  });
});

test("blocks a custom aggregate that can read an unrelated record field", () => {
  const custom = {
    init: () => 0,
    accumulate: (n: number, _v: unknown, row: Order) => n + row.id,
    merge: (a: number, b: number) => a + b,
    finalize: (n: number) => n,
  };
  const derived = [
    columns[0],
    columns[1],
    helper.accessor("amount", { type: "number", aggregate: custom }),
    columns[3],
  ] as const;
  const model = createLocalRowModel({
    columns: derived,
    rows,
    ...fixtureTiming(),
  });
  model.acquireSummaryScopes!(["all"]);
  const source = { ...table(), columns: derived, model };
  expect(() =>
    projectSheet(
      { ...source, summaries: { all: { authority: "engine" } } },
      grant,
    ),
  ).toThrow("denied");
  expect(() => projectSheet(source, grant)).not.toThrow();
});

test("malformed array grants cannot authorize all-input or measure output", async () => {
  const source = table();
  source.model.acquireSummaryScopes!(["all"]);
  expect(() =>
    projectSheet(
      { ...source, summaries: { all: { authority: "engine" } } },
      { ...grant, summaries: "disallowed" as never },
    ),
  ).toThrow("denied");
  const report = await pivot(2);
  expect(() =>
    projectSheet(report, { ...grant, measures: { some: () => true } as never }),
  ).toThrow("denied");
});

test("unsupported custom data, group and summary displays use a neutral format with notices", () => {
  const source = table([rows[0]!], true);
  source.model.acquireSummaryScopes!(["all"]);
  const format = vi.fn(() => "$");
  const styles = columns.map((c) =>
    c.id === "amount"
      ? { ...c, format, formatSummary: format, formatAggregate: format }
      : c,
  );
  const sheet = projectSheet(
    { ...source, columns: styles, summaries: { all: { authority: "engine" } } },
    grant,
  );
  expect([...sheet.validate()]).toHaveLength(2);
  const sample = previewSheet(sheet);
  expect(sample.notices.format).toBe(3);
  for (const i of [1, 2, 3])
    expect(sample.cells[i]![1]).not.toHaveProperty("format.kind");
  expect(format).not.toHaveBeenCalled();
});

test("date values keep their style while custom group and summary counts use integer cells", () => {
  const format = vi.fn(() => "#");
  const dated = [
    columns[0],
    helper.accessor("quarter", {
      type: "date",
      aggregate: "count",
      formatAggregate: format,
      formatSummary: format,
    }),
  ] as const;
  const model = createLocalRowModel({
    columns: dated,
    ...fixtureTiming(),
    rows: [{ ...rows[0]!, quarter: "1900-03-01" }],
    initialExpansion: { kind: "expanded" },
    query: { filters: [], sort: [], rowGroups: [{ columnId: "region" }] },
  });
  model.acquireSummaryScopes!(["all"]);
  const sheet = projectSheet(
    {
      ...table(),
      model,
      columns: dated,
      layout: [{ id: "quarter" }],
      summaries: { all: { authority: "engine" } },
    },
    grant,
  );
  expect([...sheet.validate()]).toHaveLength(2);
  const sample = previewSheet(sheet);
  expect(sample.notices.format).toBe(2);
  for (const i of [1, 3])
    expect(sample.cells[i]![1]).toMatchObject({
      kind: "number",
      value: 1,
      format: { kind: "integer" },
    });
  expect(sample.cells[2]![1]).toMatchObject({
    kind: "number",
    value: 61,
    format: { kind: "date" },
  });
  expect(format).not.toHaveBeenCalled();
});

test("the standard money preset keeps currency without accepting accounting", () => {
  const source = table(rows.slice(0, 1));
  for (const preset of ["money", "accounting"] as const) {
    const numberFormat = numberFormats[preset]({
      currency: "USD",
      maximumFractionDigits: 0,
    });
    const columns = source.columns.map((c) =>
      c.id === "amount" ? { ...c, numberFormat } : c,
    );
    const preview = previewSheet(projectSheet({ ...source, columns }, grant));
    expect(preview.notices.format).toBe(preset === "money" ? 0 : 1);
    if (preset === "money")
      expect(preview.cells[1]![0]).toMatchObject({
        value: 100,
        format: { kind: "currency", currency: "USD", digits: 0 },
      });
  }
  source.model.dispose();
});
