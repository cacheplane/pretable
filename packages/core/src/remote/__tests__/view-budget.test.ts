import { expect, it, vi } from "vitest";
import { RemoteCache, cacheRecordMetadata, type CacheRecord } from "../cache";
import { createRemoteModel } from "../create-remote-model";
import type { PretableRemoteModelLimits } from "../model-types";
import { createDeferredProvider } from "./fixtures/provider";
import { capabilities, type Columns, type Row } from "./fixtures/responses";

function setup(limits: Partial<PretableRemoteModelLimits> = {}) {
  const { provider } = createDeferredProvider<Row, Columns>(capabilities);
  return createRemoteModel(provider, { limits });
}

it("counts simultaneous maps and viewport buffers across grids without publishing", () => {
  const model = setup({ metadataBytes: 1024 });
  const notify = vi.fn();
  const off = model.subscribe(notify);
  const before = model.getSnapshot();
  const first = model.createViewBudget(),
    second = model.createViewBudget();
  const available = 1024 - model.getDiagnostics().metadataBytes;
  const current = first.projectionBudget.reserve(128)!;
  const candidate = first.projectionBudget.reserve(256)!;
  const visible = second.viewportBudget.reserve(available - 384)!;
  expect(model.getDiagnostics().metadataBytes).toBe(1024);
  expect(second.viewportBudget.reserve(1)).toBeUndefined();
  candidate();
  candidate();
  expect(first.viewportBudget.reserve(257)).toBeUndefined();
  expect(first.viewportBudget.reserve(256)).toBeTypeOf("function");
  first.dispose();
  current();
  expect(model.getDiagnostics().metadataBytes).toBe(640);
  visible();
  expect(model.getDiagnostics().metadataBytes).toBe(1024 - available);
  expect(model.getSnapshot()).toBe(before);
  expect(notify).not.toHaveBeenCalled();
  off();
  model.dispose();
});

it("protects both published and prepared admissions across intervening view reservations", () => {
  const cache = new RemoteCache({ metadataBytes: 512 });
  const view = cache.views.create();
  const record: CacheRecord = {
    scope: -1,
    key: "candidate",
    kind: "external",
    metadataBytes: 200,
    value: undefined,
  };
  const available = 512 - cacheRecordMetadata(record);
  const pending = cache.prepare({ records: [record] });
  if (!pending.ok) throw new Error(pending.reason);
  expect(view.projectionBudget.reserve(available + 1)).toBeUndefined();
  const release = view.viewportBudget.reserve(available)!;
  expect(cache.commit(pending.plan)).toBe(true);
  expect(cache.snapshot().metadataBytes).toBe(512);
  const drop = cache.prepare({ records: [], drops: [record] });
  if (!drop.ok) throw new Error(drop.reason);
  expect(view.viewportBudget.reserve(1)).toBeUndefined();
  release();
  expect(cache.commit(drop.plan)).toBe(true);
  const discarded = cache.prepare({ records: [record] });
  if (!discarded.ok) throw new Error(discarded.reason);
  cache.discard(discarded.plan);
  expect(view.projectionBudget.reserve(512)).toBeTypeOf("function");
  expect(cache.prepare({ records: [record] })).toEqual({
    ok: false,
    reason: "metadata-capacity",
  });
  expect(cache.reserveIngress(1)).toBeUndefined();
});

it("preserves view reservations when ordinary cache admission evicts a cold record", () => {
  const cache = new RemoteCache({ metadataBytes: 512 });
  cache.openScope(1);
  cache.views.create().viewportBudget.reserve(150);
  const old = cache.prepare({
    records: [{ scope: 1, key: "old", kind: "store", value: 1 }],
  });
  if (!old.ok) throw new Error(old.reason);
  cache.commit(old.plan);
  const next = cache.prepare({
    records: [
      { scope: 1, key: "new", kind: "external", value: 2, metadataBytes: 300 },
    ],
  });
  expect(next).toEqual({ ok: false, reason: "metadata-capacity" });
  expect(cache.get(1, "old")).toBe(1);
  const replacement: CacheRecord = {
    scope: 1,
    key: "new",
    kind: "external",
    value: 2,
    metadataBytes: 200,
  };
  const smaller = cache.prepare({ records: [replacement] });
  if (!smaller.ok) throw new Error(smaller.reason);
  expect(cache.commit(smaller.plan)).toBe(true);
  expect(cache.get(1, "old")).toBeUndefined();
  expect(cache.snapshot().metadataBytes).toBe(
    64 + 150 + cacheRecordMetadata(replacement),
  );
});

it("shares counts for selection and ranges and atomically refuses new intent", () => {
  const model = setup({ selectedIds: 3, cellRanges: 2, metadataBytes: 512 });
  const a = model.createViewBudget(),
    b = model.createViewBudget();
  expect(a.setSelection(1, 1, 128)).toBe(true);
  expect(b.setSelection(2, 1, 256)).toBe(true);
  expect(a.setSelection(2, 0, 64)).toBe(false);
  expect(a.setSelection(0, 2, 64)).toBe(false);
  expect(a.setSelection(1, 1, 257)).toBe(false);
  expect(a.setSelection(-1, 1, 32)).toBe(false);
  expect(a.setSelection(1, 1, NaN)).toBe(false);
  expect(model.getDiagnostics()).toMatchObject({
    selectedIds: 3,
    cellRanges: 2,
    metadataBytes: 384,
  });
  expect(a.setSelection(0, 0, 0)).toBe(true);
  expect(b.setSelection(3, 2, 512)).toBe(true);
  b.dispose();
  expect(model.getDiagnostics()).toMatchObject({
    selectedIds: 0,
    cellRanges: 0,
    metadataBytes: 0,
  });
});

it("reserves speculative measurements, rolls back, and accounts replacements and eviction by ID", () => {
  const model = setup({ measurements: 2, metadataBytes: 1024 });
  const a = model.createViewBudget(),
    b = model.createViewBudget();
  expect(a.measurementCap).toBe(2);
  const id = { id: "a", bytes: 192 };
  const first = a.measurementBudget.prepare([id], [], 64)!;
  expect(model.getDiagnostics().metadataBytes).toBe(320);
  expect(first.commit()).toBe(true);
  expect(first.commit()).toBe(false);
  expect(model.getDiagnostics().metadataBytes).toBe(256);
  const pending = b.measurementBudget.prepare([id], [], 512)!;
  expect(
    a.measurementBudget.prepare([{ ...id, id: "b" }], [], 0),
  ).toBeUndefined();
  expect(a.measurementBudget.prepare([], [], 1)).toBeUndefined();
  pending.cancel();
  pending.cancel();
  expect(pending.commit()).toBe(false);
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 1,
    metadataBytes: 256,
  });
  const update = a.measurementBudget.prepare([{ id: "a", bytes: 256 }], [], 0)!;
  expect(update.commit()).toBe(true);
  expect(b.measurementBudget.prepare([id], [], 0)?.commit()).toBe(true);
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 2,
    metadataBytes: 576,
  });
  const sync = a.measurementBudget.prepare([], [], 128)!;
  expect(
    a.measurementBudget.prepare([{ ...id, id: "c" }], ["a"], 0)?.commit(),
  ).toBe(true);
  expect(sync.commit()).toBe(false);
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 2,
    metadataBytes: 512,
  });
  expect(a.measurementBudget.prepare([], ["a"], 0)?.commit()).toBe(true);
  expect(a.measurementBudget.prepare([], ["c"], 0)?.commit()).toBe(true);
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 1,
    metadataBytes: 256,
  });
  expect(b.measurementBudget.prepare([], "all", 0)?.commit()).toBe(true);
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 0,
    metadataBytes: 0,
  });
});

it("refuses an underpriced variable-length measurement ID before retaining it", () => {
  const model = setup({ metadataBytes: 128 });
  const view = model.createViewBudget();
  expect(
    view.measurementBudget.prepare([{ id: "x".repeat(256), bytes: 8 }], [], 0),
  ).toBeUndefined();
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 0,
    metadataBytes: 0,
  });
});

it("rejects invalid costs and clears live and speculative owners even after model disposal", () => {
  const model = setup();
  const a = model.createViewBudget(),
    b = model.createViewBudget();
  expect(a.projectionBudget.reserve(-1)).toBeUndefined();
  expect(a.viewportBudget.reserve(1.5)).toBeUndefined();
  expect(a.measurementBudget.prepare([], [], -1)).toBeUndefined();
  expect(
    a.measurementBudget.prepare([{ id: "x", bytes: -1 }], [], 0),
  ).toBeUndefined();
  const release = a.projectionBudget.reserve(512)!;
  const tx = a.measurementBudget.prepare([{ id: "x", bytes: 128 }], [], 1024)!;
  b.setSelection(1, 1, 64);
  a.dispose();
  a.dispose();
  expect(tx.commit()).toBe(false);
  expect(a.viewportBudget.reserve(1)).toBeUndefined();
  release();
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 0,
    metadataBytes: 64,
  });
  const other = b.measurementBudget.prepare(
    [{ id: "x", bytes: 128 }],
    [],
    1024,
  )!;
  model.dispose();
  expect(other.commit()).toBe(false);
  expect(b.measurementBudget.prepare([], "all", 0)?.commit()).toBe(true);
  b.dispose();
  expect(model.createViewBudget().projectionBudget.reserve(1)).toBeUndefined();
  expect(model.getDiagnostics()).toMatchObject({
    measurements: 0,
    selectedIds: 0,
    cellRanges: 0,
    metadataBytes: 0,
  });
});
