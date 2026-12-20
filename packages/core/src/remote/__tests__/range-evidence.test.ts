import { expect, it } from "vitest";
import { RangeEvidence } from "../range-evidence";
import { range, type Row } from "./fixtures/responses";

it("rules out disjoint identities using only the sorted endpoints", () => {
  const index = new RangeEvidence<Row>();
  let reads = 0;
  const nodes = Array.from({ length: 100 }, (_, i) => ({
    kind: "leaf" as const,
    id: (i * 37) % 100,
    row: { value: i },
  }));
  const entries = new Proxy(nodes, {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  index.set("data", range(0, 100, { entries, siblingCount: 100 }));
  for (const id of [-1, 100, "50"]) {
    reads = 0;
    expect(index.find({ kind: "leaf", id })).toBeUndefined();
    expect(reads).toBeLessThanOrEqual(2);
  }
  for (const [ordinal, node] of nodes.entries()) {
    expect(index.find(node)?.ordinal).toBe(ordinal);
  }
});

it("keeps empty blocks, singleton replacements and mixed identity boundaries distinct", () => {
  const index = new RangeEvidence<Row>();
  index.set("empty", range(0, 1, { entries: [] }));
  const entries = ["0", 0, -0, -1, "2"].map((id, value) => ({
    kind: "leaf" as const,
    id,
    row: { value },
  }));
  index.set("block", range(0, 5, { entries, siblingCount: 5 }));
  for (const [ordinal, node] of entries.entries()) {
    expect(index.find(node)?.ordinal).toBe(ordinal);
  }
  expect(index.find({ kind: "group", id: "0" })).toBeUndefined();
  index.set("block", range(0, 1, { entries: [entries[2]!] }));
  expect(index.find({ kind: "leaf", id: 0 })).toBeUndefined();
  expect(index.find({ kind: "leaf", id: -0 })?.ordinal).toBe(0);
  index.delete("block");
  expect(index.find({ kind: "leaf", id: -0 })).toBeUndefined();
});

it("continues past gaps in overlapping bounds and releases replaced blocks", () => {
  const index = new RangeEvidence<Row>();
  const add = (key: string, start: number, ids: number[]) =>
    index.set(
      key,
      range(start, start + ids.length, {
        siblingCount: 10,
        entries: ids.map((id) => ({ kind: "leaf", id, row: { value: id } })),
      }),
    );
  add("a", 0, [9, 1, 5]);
  add("b", 3, [6, 3, 7]);
  expect(index.find({ kind: "leaf", id: 3 })?.ordinal).toBe(4);
  expect(index.find({ kind: "leaf", id: 4 })).toBeUndefined();
  add("b", 3, [8, 0, 2]);
  expect(index.find({ kind: "leaf", id: 3 })).toBeUndefined();
  expect(index.find({ kind: "leaf", id: 0 })?.ordinal).toBe(4);
  index.clear();
  expect(index.find({ kind: "leaf", id: 9 })).toBeUndefined();
});
