import {
  createColumnHelper,
  createLocalRowModel,
  type PretableRowId,
} from "@pretable/core";
import { expect, test, vi } from "vitest";
import { defaultMessages } from "../messages";
import { assertRangeEdit, type PretableRangeEdit } from "../range-edit";
import {
  draggedDown,
  fillEndpoint,
  fillHitBox,
  fillScrollStep,
  insideBody,
  resolveFillSource,
} from "../range-edit/fill-handle";
import type { PretableColumn } from "../types";

const grant = {
  coverage: "complete",
  generation: 1,
  columnIds: ["name"],
  fillDown: true,
  fillHandle: true,
} as const;

test("requires explicit boolean opt-ins and guarded Fill Down support", () => {
  const schema = [{ id: "name" }];
  const writer = { supportsRangeEdit: true, supportsFillDown: true };
  for (const change of [
    { fillHandle: "true" },
    { fillHandle: 1 },
    { fillHandle: null },
    { fillDown: false },
    { fillDown: undefined },
  ]) {
    expect(() =>
      assertRangeEdit(
        { ...grant, ...change } as PretableRangeEdit,
        schema,
        writer,
      ),
    ).toThrow(/fillHandle/);
  }
  expect(() =>
    assertRangeEdit(grant, schema, { supportsRangeEdit: true }),
  ).toThrow(/guards the source/);
  expect(() =>
    assertRangeEdit(
      { ...grant, fillHandle: false, fillDown: undefined },
      schema,
      { supportsRangeEdit: true },
    ),
  ).not.toThrow();
  expect(() => assertRangeEdit(grant, schema, writer)).toThrow(/fillHandle/);
  expect(() =>
    assertRangeEdit({ ...grant, fillHandle: false }, schema, writer),
  ).not.toThrow();
  const capture = vi.fn(() => () => true);
  expect(() =>
    assertRangeEdit(grant, schema, {
      ...writer,
      ɵcaptureFillDownAccess: capture,
    }),
  ).not.toThrow();
  expect(capture).not.toHaveBeenCalled();
});

const address = (rowId: PretableRowId) => ({ rowId, columnId: "name" });
const single = (rowId: PretableRowId) => {
  const anchor = address(rowId);
  return { anchor, ranges: [{ start: anchor, end: anchor }] };
};

function setup(length = 20) {
  type Row = { id: PretableRowId; name: string };
  const editable = vi.fn(() => true);
  const column = createColumnHelper<Row>().accessor("name", {
    type: "text",
    editable,
  });
  const rows = Array.from({ length }, (_, i) => ({
    id: i === 2 ? "1" : i,
    name: String(i),
  }));
  const model = createLocalRowModel({ rows, columns: [column] as const });
  const snapshot = model.getState().snapshot;
  const read = vi.fn(snapshot.dataRowAt);
  const next = vi.fn(snapshot.nextDataRow);
  const input = {
    model,
    grant,
    snapshot: { ...snapshot, dataRowAt: read, nextDataRow: next },
    displayed: [
      { ...column, pinned: "left" as const },
    ] as unknown as PretableColumn<Row>[],
    ready: true,
    completeLocalTable: true,
    selected: single(1),
    current: address(1),
  };
  return { input, editable, read, next };
}

test("requires one focused, anchored source with a possible two-cell Fill Down", () => {
  const { input } = setup();
  const { ranges } = input.selected;
  const column = input.displayed[0]!;
  expect(resolveFillSource(input)).toEqual({ ...address(1), rank: 1 });
  for (const change of [
    { grant: undefined },
    { grant: { ...grant, fillHandle: undefined } },
    { grant: { ...grant, fillHandle: false } },
    { grant: { ...grant, fillDown: false } },
    { grant: { ...grant, columnIds: [] } },
    { ready: false },
    { completeLocalTable: false },
    { displayed: [] },
    { folded: new Set(["name"]) },
    { displayed: [{ ...column, editable: false as const }] },
    { displayed: [{ ...column, parseEditValue: () => "converted" }] },
    { displayed: [{ ...column, renderEditor: () => null }] },
    { current: null },
    { current: address("1") },
    { selected: { ...input.selected, anchor: address("1") } },
    { selected: { ...input.selected, ranges: [...ranges, ...ranges] } },
    {
      selected: {
        ...input.selected,
        ranges: [{ start: address(1), end: address("1") }],
      },
    },
    {
      selected: {
        ...input.selected,
        ranges: [{ ...ranges[0]!, datasetRowSpan: { start: 1, end: 1 } }],
      },
    },
    { selected: single(100), current: address(100) },
    { selected: single(19), current: address(19) },
  ])
    expect(resolveFillSource({ ...input, ...change })).toBeUndefined();
  expect(
    resolveFillSource({
      ...setup(2).input,
      selected: single(0),
      current: address(0),
    }),
  ).toBeUndefined();
});

test("tracks typed data ranks without reading values or evaluating row callbacks", () => {
  const { input, read, editable, next } = setup();
  const source = resolveFillSource(input)!;
  const snapshot = input.snapshot;
  for (const id of [0, 1, 100])
    expect(fillEndpoint(source, snapshot, id)).toBeUndefined();
  expect(fillEndpoint(source, snapshot, "1")).toEqual({
    count: 1,
    selection: {
      anchor: address(1),
      ranges: [{ start: address(1), end: address("1") }],
    },
  });
  expect(fillEndpoint(source, snapshot, 17)).toBe("limit");
  expect(fillEndpoint(source, snapshot, 16)).toMatchObject({ count: 15 });
  expect(read).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
  expect(editable).not.toHaveBeenCalled();
});

const body = { left: 40, right: 320, top: 30, bottom: 180 };
const cell = { left: 40, right: 120, top: 150, bottom: 180 };
test("keeps the hit target inside an unclipped bottom trailing corner", () => {
  expect(fillHitBox(cell, body, false)).toEqual({
    left: 96,
    right: 120,
    top: 156,
    bottom: 180,
  });
  expect(fillHitBox(cell, body, true)).toEqual({
    left: 40,
    right: 64,
    top: 156,
    bottom: 180,
  });
  for (const change of [
    { left: 39 },
    { right: 321 },
    { top: 29 },
    { bottom: 181 },
    { right: 63 },
    { top: 157 },
  ])
    expect(fillHitBox({ ...cell, ...change }, body, false)).toBeUndefined();
  expect(insideBody(body, 40, 30)).toBe(true);
  for (const [x, y] of [
    [39, 90],
    [320, 90],
    [42, 29],
    [42, 180],
  ] as const)
    expect(insideBody(body, x, y)).toBe(false);
});

test("scrolls from the last visible source after four pixels, with bounded elapsed-time steps", () => {
  expect(draggedDown(170, 150)).toBe(false);
  expect(draggedDown(170, 173.9)).toBe(false);
  expect(draggedDown(170, 174)).toBe(true);
  expect(fillScrollStep(body, 174, 10)).toBeCloseTo(3.6);
  expect(fillScrollStep(body, 30, 10)).toBeCloseTo(-4.8);
  expect(fillScrollStep(body, 179, 5000)).toBe(16);
  expect(fillScrollStep({ ...body, bottom: 50 }, 49, 5000)).toBe(10);
  for (const y of [29, 54, 100, 156, 180])
    expect(fillScrollStep(body, y, 20)).toBe(0);
});

test("provides value-free localized hints, counts, limits and cancellation", () => {
  const label = defaultMessages.fillDownLabel;
  expect(label({ part: "handleHint" })).toBe("Drag down to fill");
  expect(label({ part: "handleDescription" })).toContain("Fill Down");
  expect(label({ part: "handleCount", count: 1 })).toBe("1 destination");
  expect(label({ part: "handleCount", count: 3, row: "Row 2" })).toContain(
    "Row 2",
  );
  expect(label({ part: "handleLimit" })).toBe(
    "Up to 15 destinations. Drag back to shorten.",
  );
  expect(label({ part: "handleInvalid" })).toContain("below");
  expect(label({ part: "handleCancelled" })).toContain("cancelled");
  expect(label({ part: "handleDeclined" })).toBe(
    "Select the range and choose Fill Down.",
  );
});
