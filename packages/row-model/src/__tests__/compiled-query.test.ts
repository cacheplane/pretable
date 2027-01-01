import { describe, expect, test, vi } from "vitest";

import {
  compareRecordRows,
  CompiledQueryComparatorError,
  CompiledQueryValidationError,
  compileQuery,
  createColumnHelper,
  filterVerdict,
  sortKeysOf,
  type CompiledAggregateLeaf,
  type PretableAggregator,
  type PretableQueryFor,
} from "../index";

interface Holding {
  id: number;
  sector: string | null;
  quantity: number | null;
  label: string;
  ignored: string;
}

const totalLabel: PretableAggregator<
  Holding,
  string,
  readonly string[],
  string
> = {
  init: () => [],
  accumulate: (accumulator, value) => [...accumulator, value],
  merge: (left, right) => [...left, ...right],
  finalize: (accumulator) => accumulator.join("|"),
};

function setup() {
  const calls = {
    sector: vi.fn((row: Holding) => row.sector),
    quantity: vi.fn((row: Holding) => row.quantity),
    label: vi.fn((row: Holding) => row.label),
    ignored: vi.fn((row: Holding) => row.ignored),
  };
  const column = createColumnHelper<Holding>();
  const columns = [
    column.accessor("sector", calls.sector, { type: "text" }),
    column.accessor("quantity", calls.quantity, {
      type: "number",
      aggregate: "sum",
    }),
    column.accessor("label", calls.label, {
      type: "text",
      aggregate: totalLabel,
    }),
    column.accessor("ignored", calls.ignored, { type: "text" }),
  ] as const;
  return { calls, columns };
}

function queryFor<TColumns>(
  value: PretableQueryFor<TColumns>,
): PretableQueryFor<TColumns> {
  return value;
}

describe("compileQuery", () => {
  test("compiles only active dependencies and evaluates each active accessor once", () => {
    const { calls, columns } = setup();
    const plan = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({
        filters: [{ columnId: "quantity", operator: "gte", value: 10 }],
        rowGroups: [{ columnId: "sector", direction: "asc" }],
        sort: [
          { columnId: "quantity", direction: "desc" },
          { columnId: "label", direction: "asc" },
        ],
      }),
    });
    const row: Holding = {
      id: 7,
      sector: "Tech",
      quantity: 20,
      label: "item 2",
      ignored: "never",
    };

    const metadata = plan.evaluate({ rowId: 7, row, sourceOrder: 3, slot: 3 });

    expect(metadata).toMatchObject({
      rowId: 7,
      row,
      sourceOrder: 3,
      groupPath: [{ columnId: "sector", value: "Tech" }],
    });
    // The verdict is not metadata: it is asked of the plan, and recorded by
    // the structure the row lands in.
    expect(
      filterVerdict(plan, { rowId: 7, row, sourceOrder: 3, slot: 3 }),
    ).toBe(true);
    // Sort keys live in the plan's store, not on metadata.
    expect(
      sortKeysOf(plan, { ...metadata, slot: metadata.sourceOrder }),
    ).toEqual([
      { columnId: "quantity", value: 20 },
      { columnId: "label", value: "item 2" },
    ]);
    expect(metadata.aggregateLeaves.map((leaf) => leaf.columnId)).toEqual([
      "quantity",
      "label",
    ]);
    expect(calls.sector).toHaveBeenCalledTimes(1);
    expect(calls.quantity).toHaveBeenCalledTimes(1);
    expect(calls.label).toHaveBeenCalledTimes(1);
    expect(calls.ignored).not.toHaveBeenCalled();
    expect(plan.activeColumnIds).toEqual(["sector", "quantity", "label"]);
  });

  test("evaluates active columns without allocating a Map per row", () => {
    const column = createColumnHelper<{ value: number }>();
    const columns = [
      column.accessor("value", { type: "number", aggregate: "sum" }),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [{ columnId: "value", operator: "gte", value: 1 }],
        rowGroups: [],
        sort: [{ columnId: "value", direction: "asc" }],
      },
    });
    let allocations = 0;
    class ObservedMap extends Map<unknown, unknown> {
      constructor(...args: ConstructorParameters<typeof Map>) {
        super(...args);
        allocations += 1;
      }
    }
    vi.stubGlobal("Map", ObservedMap);
    try {
      for (let id = 0; id < 10; id += 1) {
        plan.evaluate({
          rowId: id,
          row: { value: id },
          sourceOrder: id,
          slot: id,
        });
      }
    } finally {
      vi.unstubAllGlobals();
    }
    expect(allocations).toBe(0);
  });

  test("shares only deeply frozen group paths across rows with equal keys", () => {
    const { columns, calls } = setup();
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [],
        rowGroups: [{ columnId: "sector" }, { columnId: "label" }],
        sort: [{ columnId: "quantity", direction: "asc" }],
      },
    });
    const input = (id: number, sector: string) => ({
      rowId: id,
      sourceOrder: id,
      slot: id,
      row: { id, sector, quantity: id, label: "shared", ignored: "" },
    });

    const first = plan.evaluate(input(1, "Tech"));
    const other = plan.evaluate(input(2, "Energy"));
    const third = plan.evaluate(input(3, "Tech"));
    expect(other.groupPath[0].value).toBe("Energy");
    expect(third.groupPath).toBe(first.groupPath);
    expect(plan.evaluate(input(4, "Tech")).groupPath).toBe(first.groupPath);
    expect(plan.evaluate(input(5, "Energy")).groupPath).toBe(other.groupPath);
    expect(Object.isFrozen(first.groupPath)).toBe(true);
    expect(first.groupPath.every(Object.isFrozen)).toBe(true);
    expect(third).not.toBe(first);
    expect(third.aggregateLeaves[0].allLeaf).toMatchObject({
      id: 3,
      row: third.row,
      value: 3,
      dependency: {
        sourceOrder: 3,
        sortKeys: [{ columnId: "quantity", value: 3 }],
      },
    });
    expect(calls.sector).toHaveBeenCalledTimes(5);
    expect(calls.label).toHaveBeenCalledTimes(5);
  });

  test("reuses a small cycle of paths and evicts old paths under high cardinality", () => {
    const column = createColumnHelper<{ value: number | null | undefined }>();
    const columns = [column.accessor("value", { type: "number" })] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: { filters: [], rowGroups: [{ columnId: "value" }], sort: [] },
    });
    const path = (value: number | null | undefined) =>
      plan.evaluate({ row: { value }, rowId: 0, sourceOrder: 0, slot: 0 })
        .groupPath;

    const values = [
      NaN,
      -0,
      0,
      null,
      undefined,
      ...Array.from({ length: 32 }, (_, i) => i + 1),
    ];
    const paths = values.map(path);
    values.forEach((value, index) => {
      expect(paths[index][0].value).toBe(value);
      expect(path(value)).toBe(paths[index]);
    });
    for (let i = 33; i < 1024; i += 1) path(i);
    expect(path(NaN)).not.toBe(paths[0]);
  });

  test("leaves unsupported parent values uncached for group index validation", () => {
    const { columns } = setup();
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [],
        rowGroups: [{ columnId: "sector" }, { columnId: "label" }],
        sort: [],
      },
    });
    const invalid = {};
    const path = (id: number) =>
      plan.evaluate({
        rowId: id,
        sourceOrder: id,
        slot: id,
        row: {
          id,
          sector: invalid as never,
          label: "a",
          quantity: 1,
          ignored: "",
        },
      }).groupPath;
    const first = path(1);
    expect(first[0].value).toBe(invalid);
    expect(path(2)).not.toBe(first);
  });

  test("preserves signed zero and fractions across numeric row evaluations", () => {
    const column = createColumnHelper<{ value: number }>();
    const columns = [
      column.accessor("value", { type: "number", aggregate: "sum" }),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [],
        rowGroups: [{ columnId: "value" }],
        sort: [{ columnId: "value", direction: "asc" }],
      },
    });

    for (const [id, value] of [-0, 0, 2.5].entries()) {
      const input = { rowId: id, row: { value }, sourceOrder: id, slot: id };
      const result = plan.evaluate(input);
      expect(result.groupPath[0].value).toBe(value);
      expect(result.aggregateLeaves[0].allLeaf.value).toBe(value);
      expect(sortKeysOf(plan, input)[0].value).toBe(value);
    }
  });

  test("keeps active values local when an accessor evaluates another row", () => {
    const column = createColumnHelper<{ id: number; name: string }>();
    const input = (id: number, name: string) => ({
      rowId: id,
      row: { id, name },
      sourceOrder: id,
      slot: id,
    });
    const outer = input(1, "outer");
    const inner = input(2, "inner");
    const reads: string[] = [];
    const columns = [
      column.accessor(
        "__proto__",
        (row) => {
          reads.push(row.name);
          return row.name;
        },
        { type: "text" },
      ),
      column.accessor(
        "constructor",
        (row): number => {
          reads.push(String(row.id));
          if (row === outer.row) plan.evaluate(inner);
          return row.id;
        },
        { type: "number", aggregate: "sum" },
      ),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [
          { columnId: "__proto__", operator: "equals", value: "outer" },
        ],
        rowGroups: [{ columnId: "__proto__" }],
        sort: [],
      },
    });

    const result = plan.evaluate(outer);
    expect(result.groupPath).toEqual([
      { columnId: "__proto__", value: "outer" },
    ]);
    expect(result.aggregateLeaves[0].allLeaf.value).toBe(1);
    expect(filterVerdict(plan, outer)).toBe(true);
    expect(filterVerdict(plan, inner)).toBe(false);
    expect(reads).toEqual(["outer", "1", "inner", "2"]);
  });

  test("shares frozen empty lists while caching Quick Filter verdicts per row", () => {
    const { columns, calls } = setup();
    const read = vi.fn((_row: object, id: string | number) =>
      id === 1 ? "Tech" : "Energy",
    );
    const derivations = [columns[0]] as const;
    const plan = compileQuery<typeof derivations>({
      derivations,
      query: { filters: [], rowGroups: [], sort: [], quickFilterText: "Tech" },
      quickFilterBinding: {
        scope: {},
        locale: "en",
        readers: [read],
        validate() {},
        retire() {},
      },
    });
    const input = (id: number) => ({
      rowId: id,
      sourceOrder: id,
      slot: id,
      row: { id, sector: null, quantity: 0, label: "", ignored: "" },
    });
    const a = input(1);
    const b = input(2);
    const first = plan.evaluate(a);
    const second = plan.evaluate(b);

    expect(plan.activeColumnIds).toEqual([]);
    expect(plan.evaluate(a)).toBe(first);
    expect(second).not.toBe(first);
    expect(filterVerdict(plan, a)).toBe(true);
    expect(filterVerdict(plan, b)).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);
    expect(calls.sector).not.toHaveBeenCalled();
    for (const [left, right] of [
      [first.groupPath, second.groupPath],
      [first.aggregateLeaves, second.aggregateLeaves],
      [sortKeysOf(plan, a), sortKeysOf(plan, b)],
    ]) {
      expect(left).toEqual([]);
      expect(Object.isFrozen(left)).toBe(true);
      expect(left).toBe(right);
    }
  });

  test("returns stable cached metadata for an identical row evaluation", () => {
    const { calls, columns } = setup();
    const plan = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({ filters: [], rowGroups: [], sort: [] }),
    });
    const row: Holding = {
      id: 1,
      sector: "Tech",
      quantity: 2,
      label: "x",
      ignored: "z",
    };

    const first = plan.evaluate({ rowId: 1, row, sourceOrder: 0, slot: 0 });
    const second = plan.evaluate({ rowId: 1, row, sourceOrder: 0, slot: 0 });

    expect(second).toBe(first);
    expect(calls.quantity).toHaveBeenCalledTimes(1);
    expect(calls.label).toHaveBeenCalledTimes(1);
  });

  test("reuses the previous plan for semantically equivalent query values", () => {
    const { columns } = setup();
    const query = queryFor<typeof columns>({
      filters: [{ columnId: "quantity", operator: "gte", value: 10 }],
      rowGroups: [{ columnId: "sector", direction: "asc" }],
      sort: [{ columnId: "label", direction: "asc", nulls: "last" }],
    });
    const first = compileQuery<typeof columns>({ derivations: columns, query });
    const equivalent = compileQuery({
      derivations: [...columns],
      query: {
        filters: [{ columnId: "quantity", operator: "gte", value: 10 }],
        rowGroups: [{ columnId: "sector", direction: "asc" }],
        sort: [{ columnId: "label", direction: "asc", nulls: "last" }],
      },
      previous: first,
    });

    expect(equivalent).toBe(first);
    expect(
      compileQuery({
        derivations: columns,
        query: {
          ...query,
          rowGroups: [{ columnId: "sector" }],
          sort: [{ columnId: "label", direction: "asc" }],
        },
        previous: first,
      }),
    ).toBe(first);
    const changedInactive = [
      columns[0],
      columns[1],
      columns[2],
      { ...columns[3], accessor: (row: Holding) => row.ignored.toUpperCase() },
    ] as const;
    expect(
      compileQuery({
        derivations: changedInactive,
        query,
        previous: first,
      }),
    ).toBe(first);
    const changedActive = [
      columns[0],
      columns[1],
      { ...columns[2], accessor: (row: Holding) => row.label.toUpperCase() },
      columns[3],
    ] as const;
    expect(
      compileQuery({ derivations: changedActive, query, previous: first }),
    ).not.toBe(first);
    expect(
      compileQuery({
        derivations: columns,
        query: { ...query, sort: [{ columnId: "label", direction: "desc" }] },
        previous: first,
      }),
    ).not.toBe(first);
  });

  test("orders nullish/NaN explicitly, uses numeric and collator policies, then source order", () => {
    const { columns } = setup();
    const quantityPlan = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({
        filters: [],
        rowGroups: [],
        sort: [{ columnId: "quantity", direction: "asc", nulls: "last" }],
      }),
    });
    const make = (id: number, quantity: number | null, sourceOrder: number) =>
      quantityPlan.evaluate({
        rowId: id,
        sourceOrder,
        slot: sourceOrder,
        row: { id, sector: null, quantity, label: "same", ignored: "" },
      });
    const numeric = [
      make(1, Number.NaN, 0),
      make(2, 10, 1),
      make(3, 2, 2),
      make(4, null, 3),
    ];

    expect(
      numeric
        .sort((left, right) =>
          compareRecordRows(
            quantityPlan,
            { ...left, slot: left.sourceOrder },
            { ...right, slot: right.sourceOrder },
          ),
        )
        .map((row) => row.rowId),
    ).toEqual([3, 2, 1, 4]);

    const labelPlan = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({
        filters: [],
        rowGroups: [],
        sort: [{ columnId: "label", direction: "asc" }],
      }),
    });
    const labels = ["item 10", "Item 2", "item 2"].map((label, sourceOrder) =>
      labelPlan.evaluate({
        rowId: sourceOrder,
        sourceOrder,
        slot: sourceOrder,
        row: { id: sourceOrder, sector: null, quantity: 1, label, ignored: "" },
      }),
    );
    expect(
      labels
        .sort((left, right) =>
          compareRecordRows(
            labelPlan,
            { ...left, slot: left.sourceOrder },
            { ...right, slot: right.sourceOrder },
          ),
        )
        .map((row) => row.row.label),
    ).toEqual(["Item 2", "item 2", "item 10"]);
  });

  test("keeps explicit/default null placement absolute for descending rows and groups", () => {
    const { columns } = setup();
    const defaultLast = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({
        filters: [],
        rowGroups: [{ columnId: "sector", direction: "desc" }],
        sort: [{ columnId: "quantity", direction: "desc" }],
      }),
    });
    const nullFirst = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({
        filters: [],
        rowGroups: [{ columnId: "sector", direction: "desc", nulls: "first" }],
        sort: [{ columnId: "quantity", direction: "desc", nulls: "first" }],
      }),
    });
    const defined = defaultLast.evaluate({
      rowId: 1,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, sector: "Tech", quantity: 10, label: "", ignored: "" },
    });
    const missing = defaultLast.evaluate({
      rowId: 2,
      sourceOrder: 1,
      slot: 1,
      row: { id: 2, sector: null, quantity: null, label: "", ignored: "" },
    });
    const firstDefined = nullFirst.evaluate({
      rowId: 1,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, sector: "Tech", quantity: 10, label: "", ignored: "" },
    });
    const firstMissing = nullFirst.evaluate({
      rowId: 2,
      sourceOrder: 1,
      slot: 1,
      row: { id: 2, sector: null, quantity: null, label: "", ignored: "" },
    });

    expect(
      compareRecordRows(
        defaultLast,
        { ...defined, slot: defined.sourceOrder },
        { ...missing, slot: missing.sourceOrder },
      ),
    ).toBeLessThan(0);
    expect(
      compareRecordRows(
        nullFirst,
        { ...firstDefined, slot: firstDefined.sourceOrder },
        { ...firstMissing, slot: firstMissing.sourceOrder },
      ),
    ).toBeGreaterThan(0);
    expect(
      defaultLast.compareGroupKeys(
        0,
        defined.groupPath[0],
        missing.groupPath[0],
      ),
    ).toBeLessThan(0);
    expect(
      nullFirst.compareGroupKeys(
        0,
        firstDefined.groupPath[0],
        firstMissing.groupPath[0],
      ),
    ).toBeGreaterThan(0);
  });

  test("applies typed filters and emits one aggregate leaf per aggregated column", () => {
    const { columns } = setup();
    const plan = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({
        filters: [{ columnId: "quantity", operator: "gte", value: 10 }],
        rowGroups: [],
        sort: [],
      }),
    });
    const hiddenInput = {
      rowId: 1 as const,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, sector: null, quantity: 5, label: "a", ignored: "" },
    };
    const visibleInput = {
      rowId: 2 as const,
      sourceOrder: 1,
      slot: 1,
      row: { id: 2, sector: null, quantity: 10, label: "b", ignored: "" },
    };
    const hidden = plan.evaluate(hiddenInput);
    const visible = plan.evaluate(visibleInput);

    expect(filterVerdict(plan, hiddenInput)).toBe(false);
    expect(filterVerdict(plan, visibleInput)).toBe(true);
    const hiddenDependency = hidden.aggregateLeaves[0].allLeaf.dependency;
    const visibleDependency = visible.aggregateLeaves[0].allLeaf.dependency;
    expect(hiddenDependency).toEqual({ sourceOrder: 0, sortKeys: [] });
    expect(visibleDependency).toEqual({ sourceOrder: 1, sortKeys: [] });
    expect(Object.isFrozen(hiddenDependency)).toBe(true);
    expect(hiddenDependency).toBe(hidden.aggregateLeaves[1].allLeaf.dependency);
    expect(hiddenDependency.sortKeys).toBe(visibleDependency.sortKeys);
    // A failing row's leaves are built exactly like a passing row's: which
    // aggregate TREE a leaf joins is the consumer's decision, made from the
    // verdict above, so the metadata carries no filtered variant of its own.
    for (const metadata of [hidden, visible]) {
      expect(metadata.aggregateLeaves.length).toBeGreaterThan(0);
      expect(metadata.aggregateLeaves.every((leaf) => leaf.allLeaf.row)).toBe(
        true,
      );
      expect(
        metadata.aggregateLeaves.every(
          (leaf) => !Object.hasOwn(leaf, "filteredLeaf"),
        ),
      ).toBe(true);
    }
  });

  test("retains exact built-in and custom aggregate leaf inference", () => {
    const { columns } = setup();
    const metadata = compileQuery({
      derivations: columns,
      query: queryFor<typeof columns>({ filters: [], rowGroups: [], sort: [] }),
    }).evaluate({
      rowId: 1,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, sector: "Tech", quantity: 2, label: "x", ignored: "" },
    });

    const quantity = metadata.aggregateLeaves.find(
      (leaf) => leaf.columnId === "quantity",
    );
    if (quantity?.columnId === "quantity") {
      const value: number | null = quantity.allLeaf.value;
      const aggregate: "sum" = quantity.aggregate;
      void value;
      void aggregate;
    }
    const label = metadata.aggregateLeaves.find(
      (leaf) => leaf.columnId === "label",
    );
    if (label?.columnId === "label") {
      const value: string = label.allLeaf.value;
      const aggregate: typeof totalLabel = label.aggregate;
      void value;
      void aggregate;
    }
    const typed: readonly CompiledAggregateLeaf<typeof columns, number>[] =
      metadata.aggregateLeaves;
    expect(typed).toHaveLength(2);
  });

  test.each([
    [
      "unknown query column",
      (columns: ReturnType<typeof setup>["columns"]) => ({
        derivations: columns,
        query: {
          filters: [],
          rowGroups: [],
          sort: [{ columnId: "missing", direction: "asc" }],
        },
      }),
    ],
    [
      "invalid direction",
      (columns: ReturnType<typeof setup>["columns"]) => ({
        derivations: columns,
        query: {
          filters: [],
          rowGroups: [],
          sort: [{ columnId: "label", direction: "sideways" }],
        },
      }),
    ],
    [
      "wrong operator for column",
      (columns: ReturnType<typeof setup>["columns"]) => ({
        derivations: columns,
        query: {
          filters: [{ columnId: "quantity", operator: "contains", value: 2 }],
          rowGroups: [],
          sort: [],
        },
      }),
    ],
    [
      "missing filter operand",
      (columns: ReturnType<typeof setup>["columns"]) => ({
        derivations: columns,
        query: {
          filters: [{ columnId: "quantity", operator: "gte" }],
          rowGroups: [],
          sort: [],
        },
      }),
    ],
  ])(
    "rejects invalid runtime descriptors when types are bypassed: %s",
    (_label, makeInput) => {
      const { columns } = setup();
      expect(() => compileQuery(makeInput(columns) as never)).toThrow(
        TypeError,
      );
    },
  );

  test("negative control accepts valid runtime descriptors through the same bypass", () => {
    const { columns } = setup();
    expect(() =>
      compileQuery({
        derivations: columns,
        query: {
          filters: [{ columnId: "quantity", operator: "gte", value: 2 }],
          rowGroups: [{ columnId: "sector", direction: "asc" }],
          sort: [{ columnId: "label", direction: "desc", nulls: "first" }],
        },
      } as never),
    ).not.toThrow();
  });

  test("owns immutable query/derivation snapshots without cloning domain rows", () => {
    const { columns } = setup();
    const aggregateOption = { label: "stable" };
    const mutableAggregate = { ...totalLabel, option: aggregateOption };
    const mutableColumns = [
      columns[0],
      columns[1],
      { ...columns[2], aggregate: mutableAggregate },
      columns[3],
    ] as const;
    const operand = [1, 3];
    const inputQuery = {
      filters: [{ columnId: "quantity", operator: "between", value: operand }],
      rowGroups: [],
      sort: [],
    } as never;
    const plan = compileQuery<typeof mutableColumns>({
      derivations: mutableColumns,
      query: inputQuery,
    });
    const row: Holding = {
      id: 1,
      sector: "Tech",
      quantity: 2,
      label: "x",
      ignored: "",
    };
    const metadata = plan.evaluate({ rowId: 1, row, sourceOrder: 0, slot: 0 });

    operand[0] = 100;
    aggregateOption.label = "mutated";
    (
      mutableAggregate as unknown as {
        finalize: (value: readonly string[]) => string;
      }
    ).finalize = () => "mutated";

    expect(plan.query).not.toBe(inputQuery);
    expect(plan.derivations).not.toBe(mutableColumns);
    expect(Object.isFrozen(plan.query)).toBe(true);
    expect(Object.isFrozen(plan.query.filters)).toBe(true);
    expect(Object.isFrozen(plan.derivations)).toBe(true);
    expect(metadata.row).toBe(row);
    expect(metadata.aggregateLeaves[0].allLeaf.row).toBe(row);
    const label = metadata.aggregateLeaves.find(
      (leaf) => leaf.columnId === "label",
    );
    if (label?.columnId !== "label") throw new Error("missing label leaf");
    expect(label.aggregate.finalize(["a", "b"])).toBe("a|b");
    const capturedAggregate = label.aggregate as typeof mutableAggregate;
    expect(capturedAggregate.option).toEqual({ label: "stable" });
    expect(Object.isFrozen(capturedAggregate.option)).toBe(true);
    expect(label.aggregate).not.toBe(mutableAggregate);
    expect(Object.isFrozen(label.aggregate)).toBe(true);
  });

  test("treats conjunctive filter order and equivalent aggregator wrappers semantically", () => {
    const { columns } = setup();
    const query = queryFor<typeof columns>({
      filters: [
        { columnId: "quantity", operator: "gte", value: 10 },
        { columnId: "sector", operator: "contains", value: "tech" },
      ],
      rowGroups: [],
      sort: [],
    });
    const first = compileQuery<typeof columns>({ derivations: columns, query });
    const equivalentColumns = [
      columns[0],
      columns[1],
      { ...columns[2], aggregate: { ...totalLabel } },
      columns[3],
    ] as const;

    const equivalent = compileQuery({
      derivations: equivalentColumns,
      query: {
        ...query,
        filters: [query.filters[1], query.filters[0]],
      },
      previous: first,
    });

    expect(equivalent).toBe(first);
  });

  test.each([
    ["number string", "number", "gte", "2"],
    ["number NaN", "number", "gte", Number.NaN],
    ["number range member", "number", "between", [1, "2"]],
    ["text number", "text", "contains", 2],
    ["enum non-string member", "enum", "isAnyOf", [1]],
    ["boolean number member", "boolean", "isAnyOf", [1]],
  ])(
    "rejects runtime operand/type mismatches with structured context: %s",
    (_label, type, operator, value) => {
      const column = createColumnHelper<{ id: number; value: string }>();
      const columns = [
        column.accessor("value", { type: type as never }),
      ] as const;
      let caught: unknown;
      try {
        compileQuery({
          derivations: columns,
          query: {
            filters: [{ columnId: "value", operator, value }],
            rowGroups: [],
            sort: [],
          },
        } as never);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(CompiledQueryValidationError);
      expect(caught).toMatchObject({
        code: "invalid-query",
        columnId: "value",
        path: "query.filters[0].value",
      });
    },
  );

  test.each([
    ["a real boolean", [true]],
    ["the documented string literal", ["true"]],
  ])(
    "accepts a boolean isAnyOf/isNoneOf operand of %s and evaluates it correctly",
    (_label, operand) => {
      interface Flagged {
        id: number;
        active: boolean;
      }
      const column = createColumnHelper<Flagged>();
      const columns = [column.accessor("active", { type: "boolean" })] as const;

      // Should not throw: this is the compiled-query half of the boundary
      // the funnel's toColumnFilter() output must clear.
      const isAnyOf = compileQuery<typeof columns>({
        derivations: columns,
        query: {
          filters: [
            { columnId: "active", operator: "isAnyOf", value: operand },
          ],
          rowGroups: [],
          sort: [],
        } as never,
      });
      const isNoneOf = compileQuery<typeof columns>({
        derivations: columns,
        query: {
          filters: [
            { columnId: "active", operator: "isNoneOf", value: operand },
          ],
          rowGroups: [],
          sort: [],
        } as never,
      });

      const trueRow: Flagged = { id: 1, active: true };
      const falseRow: Flagged = { id: 2, active: false };

      // The operand always coerces to `true`, so isAnyOf must match the true
      // row and exclude the false row, and isNoneOf must do the reverse.
      expect(
        filterVerdict(isAnyOf, {
          rowId: 1,
          row: trueRow,
          sourceOrder: 0,
          slot: 0,
        }),
      ).toBe(true);
      expect(
        filterVerdict(isAnyOf, {
          rowId: 2,
          row: falseRow,
          sourceOrder: 0,
          slot: 0,
        }),
      ).toBe(false);
      expect(
        filterVerdict(isNoneOf, {
          rowId: 1,
          row: trueRow,
          sourceOrder: 0,
          slot: 0,
        }),
      ).toBe(false);
      expect(
        filterVerdict(isNoneOf, {
          rowId: 2,
          row: falseRow,
          sourceOrder: 0,
          slot: 0,
        }),
      ).toBe(true);
    },
  );

  test("boolean isAnyOf accepts a mix of real booleans and the documented string literals", () => {
    interface Flagged {
      id: number;
      active: boolean;
    }
    const column = createColumnHelper<Flagged>();
    const columns = [column.accessor("active", { type: "boolean" })] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [
          { columnId: "active", operator: "isAnyOf", value: [true, "false"] },
        ],
        rowGroups: [],
        sort: [],
      } as never,
    });

    // Both states are in the operand set, so every row matches.
    expect(
      filterVerdict(plan, {
        rowId: 1,
        row: { id: 1, active: true },
        sourceOrder: 0,
        slot: 0,
      }),
    ).toBe(true);
    expect(
      filterVerdict(plan, {
        rowId: 2,
        row: { id: 2, active: false },
        sourceOrder: 0,
        slot: 0,
      }),
    ).toBe(true);
  });

  test("boolean isAnyOf with only the false operand matches the false row, not the true row", () => {
    interface Flagged {
      id: number;
      active: boolean;
    }
    const column = createColumnHelper<Flagged>();
    const columns = [column.accessor("active", { type: "boolean" })] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [
          { columnId: "active", operator: "isAnyOf", value: ["false"] },
        ],
        rowGroups: [],
        sort: [],
      } as never,
    });

    expect(
      filterVerdict(plan, {
        rowId: 1,
        row: { id: 1, active: false },
        sourceOrder: 0,
        slot: 0,
      }),
    ).toBe(true);
    expect(
      filterVerdict(plan, {
        rowId: 2,
        row: { id: 2, active: true },
        sourceOrder: 0,
        slot: 0,
      }),
    ).toBe(false);
  });

  test("rejects cyclic and unsupported operands explicitly", () => {
    const { columns } = setup();
    const cycle: unknown[] = [];
    cycle.push(cycle);

    expect(() =>
      compileQuery({
        derivations: columns,
        query: {
          filters: [{ columnId: "sector", operator: "contains", value: cycle }],
          rowGroups: [],
          sort: [],
        },
      } as never),
    ).toThrow(CompiledQueryValidationError);
  });

  test("reports comparator column and both row IDs without reevaluating accessors", () => {
    const calls = vi.fn((row: { id: number; value: number }) => row.value);
    const column = createColumnHelper<{ id: number; value: number }>();
    const columns = [
      column.accessor("value", calls, {
        type: "number",
        compare: () => {
          throw new Error("broken compare");
        },
      }),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [],
        rowGroups: [],
        sort: [{ columnId: "value", direction: "asc" }],
      },
    });
    const left = plan.evaluate({
      rowId: 11,
      sourceOrder: 0,
      slot: 0,
      row: { id: 11, value: 1 },
    });
    const right = plan.evaluate({
      rowId: 22,
      sourceOrder: 1,
      slot: 1,
      row: { id: 22, value: 2 },
    });
    let caught: unknown;
    try {
      compareRecordRows(
        plan,
        { ...left, slot: left.sourceOrder },
        { ...right, slot: right.sourceOrder },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CompiledQueryComparatorError);
    expect(caught).toMatchObject({
      code: "comparator-failed",
      columnId: "value",
      rowId: 11,
      rowIds: [11, 22],
    });
    expect(calls).toHaveBeenCalledTimes(2);
  });

  test("captures every caller-owned query, derivation, and aggregator property once", () => {
    const reads = new Map<string, number>();
    const record = (name: string) =>
      reads.set(name, (reads.get(name) ?? 0) + 1);
    const counted = (name: string, value: unknown) => ({
      enumerable: true,
      get() {
        record(name);
        return value;
      },
    });
    const countedArray = (name: string, entries: unknown[]) =>
      new Proxy(entries, {
        get(target, property, receiver) {
          if (property === "length" || /^\d+$/.test(String(property))) {
            record(`${name}.${String(property)}`);
          }
          return Reflect.get(target, property, receiver);
        },
      });
    const init = () => ({ total: 0 });
    const accumulate = (accumulator: { total: number }, value: number) => ({
      total: accumulator.total + value,
    });
    const merge = (left: { total: number }, right: { total: number }) => ({
      total: left.total + right.total,
    });
    const finalize = (accumulator: { total: number }) => accumulator.total;
    const snapshotAccumulator = (accumulator: { total: number }) => ({
      total: accumulator.total,
    });
    const aggregator = Object.defineProperties(
      {},
      {
        init: counted("aggregate.init", init),
        accumulate: counted("aggregate.accumulate", accumulate),
        merge: counted("aggregate.merge", merge),
        finalize: counted("aggregate.finalize", finalize),
        snapshotAccumulator: counted(
          "aggregate.snapshotAccumulator",
          snapshotAccumulator,
        ),
        option: counted("aggregate.option", { precision: 2 }),
      },
    );
    const accessor = (row: { id: number; value: number }) => row.value;
    const derivation = Object.defineProperties(
      {},
      {
        id: counted("derivation.id", "value"),
        type: counted("derivation.type", "number"),
        accessor: counted("derivation.accessor", accessor),
        value: counted("derivation.value", accessor),
        compare: counted("derivation.compare", undefined),
        aggregate: counted("derivation.aggregate", aggregator),
      },
    );
    const filter = Object.defineProperties(
      {},
      {
        columnId: counted("filter.columnId", "value"),
        operator: counted("filter.operator", "gte"),
        value: counted("filter.value", 2),
      },
    );
    const query = Object.defineProperties(
      {},
      {
        filters: counted("query.filters", countedArray("filters", [filter])),
        sort: counted("query.sort", countedArray("sort", [])),
        rowGroups: counted("query.rowGroups", countedArray("rowGroups", [])),
      },
    );
    const input = Object.defineProperties(
      {},
      {
        derivations: counted(
          "input.derivations",
          countedArray("derivations", [derivation]),
        ),
        query: counted("input.query", query),
        previous: counted("input.previous", undefined),
      },
    );

    const plan = compileQuery(input as never);
    plan.evaluate({
      rowId: 1,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, value: 3 },
    });

    expect(Object.fromEntries(reads)).toEqual({
      "input.derivations": 1,
      "input.query": 1,
      "input.previous": 1,
      "derivations.length": 1,
      "derivations.0": 1,
      "derivation.id": 1,
      "derivation.type": 1,
      "derivation.accessor": 1,
      "derivation.value": 1,
      "derivation.compare": 1,
      "derivation.aggregate": 1,
      "aggregate.init": 1,
      "aggregate.accumulate": 1,
      "aggregate.merge": 1,
      "aggregate.finalize": 1,
      "aggregate.snapshotAccumulator": 1,
      "aggregate.option": 1,
      "query.filters": 1,
      "query.sort": 1,
      "query.rowGroups": 1,
      "filters.length": 1,
      "filters.0": 1,
      "sort.length": 1,
      "rowGroups.length": 1,
      "filter.columnId": 1,
      "filter.operator": 1,
      "filter.value": 1,
    });
  });

  test.each(["derivations", "filters", "sort", "rowGroups"] as const)(
    "wraps a throwing %s array index with its exact capture path",
    (area) => {
      const { input, path } = arrayCaptureInput(area, "throwing-index");
      let caught: unknown;
      try {
        compileQuery(input as never);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(CompiledQueryValidationError);
      expect(caught).toMatchObject({ path });
      expect((caught as Error).cause).toBeInstanceOf(Error);
    },
  );

  test.each(["derivations", "filters", "sort", "rowGroups"] as const)(
    "rejects a sparse %s array at its missing index",
    (area) => {
      const { input, path } = arrayCaptureInput(area, "sparse");

      expect(() => compileQuery(input as never)).toThrowError(
        expect.objectContaining({
          name: "CompiledQueryValidationError",
          detail: "array index is missing",
          path,
        }),
      );
    },
  );

  test.each(["derivations", "filters", "sort", "rowGroups"] as const)(
    "wraps a throwing %s proxy length read with its exact capture path",
    (area) => {
      const { input, path } = arrayCaptureInput(area, "throwing-length");
      let caught: unknown;
      try {
        compileQuery(input as never);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(CompiledQueryValidationError);
      expect(caught).toMatchObject({ path });
      expect((caught as Error).cause).toBeInstanceOf(Error);
    },
  );

  test.each(["derivations", "filters", "sort", "rowGroups"] as const)(
    "wraps a throwing %s proxy index-presence trap with its exact capture path",
    (area) => {
      const { input, path } = arrayCaptureInput(area, "throwing-presence");
      let caught: unknown;
      try {
        compileQuery(input as never);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(CompiledQueryValidationError);
      expect(caught).toMatchObject({ path });
      expect((caught as Error).cause).toBeInstanceOf(Error);
    },
  );

  test.each([
    [
      "query value",
      () => {
        const { columns } = setup();
        const filter = Object.defineProperties(
          {},
          {
            columnId: { enumerable: true, value: "quantity" },
            operator: { enumerable: true, value: "gte" },
            value: {
              enumerable: true,
              get() {
                throw new Error("value getter");
              },
            },
          },
        );
        return {
          input: {
            derivations: columns,
            query: { filters: [filter], sort: [], rowGroups: [] },
          },
          path: "query.filters[0].value",
          columnId: "quantity",
        };
      },
    ],
    [
      "derivation accessor",
      () => {
        const derivation = Object.defineProperties(
          {},
          {
            id: { enumerable: true, value: "value" },
            type: { enumerable: true, value: "number" },
            accessor: {
              enumerable: true,
              get() {
                throw new Error("accessor getter");
              },
            },
            value: { enumerable: true, value: () => 1 },
            compare: { enumerable: true, value: undefined },
            aggregate: { enumerable: true, value: undefined },
          },
        );
        return {
          input: {
            derivations: [derivation],
            query: { filters: [], sort: [], rowGroups: [] },
          },
          path: "derivations[0].accessor",
          columnId: "value",
        };
      },
    ],
    [
      "aggregator callback",
      () => {
        const aggregator = Object.defineProperties(
          {},
          {
            init: {
              enumerable: true,
              get() {
                throw new Error("init getter");
              },
            },
            accumulate: { enumerable: true, value: () => 0 },
            merge: { enumerable: true, value: () => 0 },
            finalize: { enumerable: true, value: () => 0 },
          },
        );
        return throwingAggregateInput(aggregator, "aggregate.init");
      },
    ],
    [
      "aggregator option",
      () => {
        const aggregator = Object.defineProperties(
          {
            init: () => 0,
            accumulate: () => 0,
            merge: () => 0,
            finalize: () => 0,
          },
          {
            option: {
              enumerable: true,
              get() {
                throw new Error("option getter");
              },
            },
          },
        );
        return throwingAggregateInput(aggregator, "aggregate.option");
      },
    ],
  ])(
    "wraps throwing capture getters with structured context: %s",
    (_label, make) => {
      const { input, path, columnId } = make();
      let caught: unknown;
      try {
        compileQuery(input as never);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(CompiledQueryValidationError);
      expect(caught).toMatchObject({ path, columnId });
    },
  );

  test(
    "captures one aggregator object per plan across 100,000 row evaluations",
    { timeout: 30_000 },
    () => {
      let optionReads = 0;
      const aggregate = Object.defineProperties(
        {
          init: () => 0,
          accumulate: (accumulator: number, value: number) =>
            accumulator + value,
          merge: (left: number, right: number) => left + right,
          finalize: (accumulator: number) => accumulator,
        },
        {
          option: {
            enumerable: true,
            get() {
              optionReads += 1;
              return { precision: 2 };
            },
          },
        },
      );
      const column = createColumnHelper<{ id: number; value: number }>();
      const columns = [
        column.accessor("value", {
          type: "number",
          aggregate,
        }),
      ] as const;
      const plan = compileQuery<typeof columns>({
        derivations: columns,
        query: { filters: [], sort: [], rowGroups: [] },
      });
      let captured: object | undefined;

      for (let index = 0; index < 100_000; index += 1) {
        const metadata = plan.evaluate({
          rowId: index,
          sourceOrder: index,
          slot: index,
          row: { id: index, value: index },
        });
        const current = metadata.aggregateLeaves[0].aggregate;
        captured ??= current;
        expect(current).toBe(captured);
      }

      expect(optionReads).toBe(1);
    },
  );

  test("rejects non-number and NaN row comparator results but accepts Infinity", () => {
    let result: unknown = "invalid";
    const column = createColumnHelper<{ id: number; value: number }>();
    const columns = [
      column.accessor("value", {
        type: "number",
        compare: () => result as number,
      }),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [],
        rowGroups: [],
        sort: [{ columnId: "value", direction: "asc" }],
      },
    });
    const left = plan.evaluate({
      rowId: 1,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, value: 1 },
    });
    const right = plan.evaluate({
      rowId: 2,
      sourceOrder: 1,
      slot: 1,
      row: { id: 2, value: 2 },
    });

    const leftInput = { ...left, slot: left.sourceOrder };
    const rightInput = { ...right, slot: right.sourceOrder };

    for (const invalid of ["invalid", Number.NaN]) {
      result = invalid;
      expect(() => compareRecordRows(plan, leftInput, rightInput)).toThrowError(
        expect.objectContaining({
          name: "CompiledQueryComparatorError",
          columnId: "value",
          rowIds: [1, 2],
        }),
      );
    }
    result = Number.POSITIVE_INFINITY;
    expect(compareRecordRows(plan, leftInput, rightInput)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  test("includes group values when a custom group comparator returns NaN", () => {
    const column = createColumnHelper<{ id: number; group: string }>();
    const columns = [
      column.accessor("group", {
        type: "text",
        compare: () => Number.NaN,
      }),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        filters: [],
        sort: [],
        rowGroups: [{ columnId: "group" }],
      },
    });
    const left = plan.evaluate({
      rowId: 1,
      sourceOrder: 0,
      slot: 0,
      row: { id: 1, group: "a" },
    });
    const right = plan.evaluate({
      rowId: 2,
      sourceOrder: 1,
      slot: 1,
      row: { id: 2, group: "b" },
    });
    let caught: unknown;
    try {
      plan.compareGroupKeys(0, left.groupPath[0], right.groupPath[0]);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CompiledQueryComparatorError);
    expect(caught).toMatchObject({
      columnId: "group",
      rowIds: undefined,
      groupValues: ["a", "b"],
    });
  });
});

function throwingAggregateInput(aggregator: object, suffix: string) {
  const derivation = {
    id: "value",
    type: "number",
    accessor: () => 1,
    value: () => 1,
    compare: undefined,
    aggregate: aggregator,
  };
  return {
    input: {
      derivations: [derivation],
      query: { filters: [], sort: [], rowGroups: [] },
    },
    path: `derivations[0].${suffix}`,
    columnId: "value",
  };
}

type ArrayCaptureArea = "derivations" | "filters" | "sort" | "rowGroups";
type ArrayCaptureFailure =
  "throwing-index" | "sparse" | "throwing-length" | "throwing-presence";

function arrayCaptureInput(
  area: ArrayCaptureArea,
  failure: ArrayCaptureFailure,
): { input: object; path: string } {
  const column = createColumnHelper<{ id: number; value: number }>();
  const derivation = column.accessor("value", { type: "number" });
  const entries = {
    derivations: derivation,
    filters: { columnId: "value", operator: "gte", value: 1 },
    sort: { columnId: "value", direction: "asc" },
    rowGroups: { columnId: "value" },
  } as const;
  const array = arrayWithCaptureFailure(entries[area], failure);
  const query = {
    filters: area === "filters" ? array : [],
    sort: area === "sort" ? array : [],
    rowGroups: area === "rowGroups" ? array : [],
  };
  const input = {
    derivations: area === "derivations" ? array : [derivation],
    query,
  };
  const prefix = area === "derivations" ? "derivations" : `query.${area}`;
  return {
    input,
    path: failure === "throwing-length" ? `${prefix}.length` : `${prefix}[0]`,
  };
}

function arrayWithCaptureFailure(
  entry: unknown,
  failure: ArrayCaptureFailure,
): unknown[] {
  if (failure === "sparse") return new Array(1) as unknown[];
  const array = [entry];
  if (failure === "throwing-index") {
    Object.defineProperty(array, 0, {
      configurable: true,
      get() {
        throw new Error("index getter");
      },
    });
    return array;
  }
  return new Proxy(array, {
    get(target, property, receiver) {
      if (failure === "throwing-length" && property === "length") {
        throw new Error("length trap");
      }
      return Reflect.get(target, property, receiver);
    },
    getOwnPropertyDescriptor(target, property) {
      if (failure === "throwing-presence" && property === "0") {
        throw new Error("presence trap");
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    },
  });
}
