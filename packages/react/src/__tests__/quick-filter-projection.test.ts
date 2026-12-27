import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { expect, it } from "vitest";
import { projectSheet } from "../excel/projection";
import type { ExcelScopeSnapshot } from "../excel/types";

it("authorizes custom text dependencies transitively even for a direct column omitted from output", async () => {
  const rows = [{ id: "1", name: "Ada", amount: 20, private: "west" }];
  type Row = (typeof rows)[number];
  const c = createColumnHelper<Row>();
  const columns = [
    c.accessor("name", { type: "text" }),
    c.accessor("amount", { type: "number" }),
    c.accessor("private", { type: "text" }),
  ] as const;
  const model = createLocalRowModel({
    rows,
    columns,
    quickFilter: {
      generation: 1,
      coverage: "complete",
      columns: [{ id: "name", getText: ({ row }) => row.private }],
    },
  });
  const quickFilter = {
    scope: {},
    locale: "en",
    columns: [{ id: "name", accessor: columns[0].accessor, custom: true }],
  };
  model.ɵquickFilter!.bind({}, quickFilter);
  await model.setQuery({
    filters: [],
    rowGroups: [],
    sort: [],
    quickFilterText: "west",
  }).finished;
  const source = {
    sourceId: "people",
    model,
    columns,
    layout: [{ id: "amount" }],
    mode: "rows",
    view: "table",
    complete: true,
    busy: false,
    quickFilter,
  } as const;
  const grant: ExcelScopeSnapshot = {
    generation: 1,
    sourceId: "people",
    coverage: "complete",
    views: ["table"],
    fields: ["amount", "name", "private"],
  };
  expect(() => projectSheet(source, grant)).toThrow("denied");
  const computed = { name: ["private"] };
  expect(() =>
    projectSheet(source, { ...grant, fields: ["amount", "name"], computed }),
  ).toThrow("denied");
  expect(() =>
    projectSheet(source, {
      ...grant,
      computed: { ...computed, private: ["name"] },
    }),
  ).toThrow("denied");
  expect(() =>
    projectSheet(source, {
      ...grant,
      fields: [...grant.fields, "unknown"],
      computed: { ...computed, private: ["unknown"] },
    }),
  ).toThrow("denied");
  expect(() =>
    projectSheet(source, { ...grant, fields: ["amount", "private"], computed }),
  ).toThrow("denied");
  expect(projectSheet(source, { ...grant, computed }).cell(1, 0)).toMatchObject(
    { value: 20 },
  );
  expect(() =>
    projectSheet(
      { ...source, quickFilter: { ...quickFilter, scope: {} } },
      { ...grant, computed },
    ),
  ).toThrow("unavailable");
});
