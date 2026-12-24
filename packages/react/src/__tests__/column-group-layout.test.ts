import { expect, test } from "vitest";
import { groupMask, indexGroups, planBands } from "../column-groups";

test("ten thousand leaves produce only the mounted fragments, with pin sides and offsets intact", () => {
  const leaves = Array.from({ length: 10000 }, (_, i) => String(i));
  const tree = indexGroups([
    {
      id: "all",
      header: "All",
      children: [
        {
          id: "detail",
          header: "Detail",
          children: leaves,
          collapsedColumns: ["9999"],
        },
      ],
    },
  ]);
  const columns = [0, 4200, 4201, 4202, 9998, 9999].map((index) => ({
    index,
    id: String(index),
    width: 100,
    left: index * 100,
    ...(index === 0
      ? { pinned: "left" as const }
      : index >= 9998
        ? { pinned: "right" as const, right: (9999 - index) * 100 }
        : {}),
  }));
  const bands = planBands(tree, columns, { columnId: "4202", width: 125 });
  expect(bands).toHaveLength(2);
  for (const row of bands) {
    expect(row.map((b) => [b.index, b.width, b.ids.length, b.right])).toEqual([
      [0, 100, 1, undefined],
      [4200, 325, 3, undefined],
      [9998, 200, 2, 0],
    ]);
  }
  const mask = groupMask(
    tree.groups,
    new Set(["detail"]),
    leaves.map((id) => ({ id })),
  );
  expect(mask.size).toBe(9999);
  expect(mask.has("9999")).toBe(false);
});
test("ambiguous definitions fail before rendering", () => {
  const g = { id: "team", header: "Team", children: ["name"] };
  expect(() => indexGroups([g, g])).toThrow(/unique/);
  expect(() => indexGroups([g, { ...g, id: "other" }])).toThrow(/Duplicate/);
  expect(() => indexGroups([{ ...g, collapsedColumns: ["other"] }])).toThrow(
    /descendants/,
  );
});
