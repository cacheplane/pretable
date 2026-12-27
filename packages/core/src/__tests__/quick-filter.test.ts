import { expect, expectTypeOf, test } from "vitest";
import { createColumnHelper, createLocalRowModel } from "../index";

type Order = { id: number; code: string };
const columns = [
  createColumnHelper<Order>().accessor("code", { type: "text" }),
] as const;
const rows = [{ id: 42, code: "west" }];
const presentation = {
  scope: {},
  locale: "en",
  columns: [{ id: "code", accessor: columns[0].accessor }],
};
const query = { filters: [], sort: [], rowGroups: [], quickFilterText: "west" };

test("default and explicit IDs reach only the granted provider", async () => {
  const model = createLocalRowModel({
    columns,
    rows,
    quickFilter: {
      generation: 0,
      coverage: "complete",
      columns: [
        {
          id: "code",
          getText({ row, rowId, columnId }) {
            expectTypeOf(row).toEqualTypeOf<Order>();
            expectTypeOf(rowId).toEqualTypeOf<number>();
            expectTypeOf(columnId).toEqualTypeOf<"code">();
            return rowId === 42 ? row.code : null;
          },
        },
      ],
    },
  });
  model.ɵquickFilter!.bind({}, presentation);
  await model.setQuery(query).finished;
  expect(model.getState().snapshot.firstDataRow()?.rowId).toBe(42);

  const custom = createLocalRowModel({
    columns,
    rows,
    getRowId: (row) => row.code,
    quickFilter: {
      generation: 1,
      coverage: "complete",
      columns: [
        {
          id: "code",
          getText({ rowId }) {
            expectTypeOf(rowId).toEqualTypeOf<string>();
            return rowId;
          },
        },
      ],
    },
  });
  custom.ɵquickFilter!.bind({}, presentation);
  await custom.setQuery(query).finished;
  expect(custom.getState().snapshot.firstDataRow()?.rowId).toBe("west");
});
