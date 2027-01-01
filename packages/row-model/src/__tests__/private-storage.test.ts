import { expect, expectTypeOf, test, vi } from "vitest";
import {
  createPrivateStorage,
  type stateType,
} from "../persistent/private-storage";

function createBox() {
  const storage = createPrivateStorage();
  class Box<K> {
    declare readonly [stateType]: { value: K };

    constructor(value: K) {
      return storage.create(this, { value });
    }

    get() {
      return storage.read(this).value;
    }
  }
  return { Box, storage };
}

test("keeps state off instances and prototypes while preserving typed methods", () => {
  const { Box, storage } = createBox();
  const box = new Box(42);
  expectTypeOf(box.get()).toEqualTypeOf<number>();
  expectTypeOf(storage.read(new Box("s"))).toEqualTypeOf<{ value: string }>();
  expect(Reflect.ownKeys(box)).toEqual([]);
  const shard = Object.getPrototypeOf(box);
  expect(Reflect.ownKeys(shard)).toEqual([]);
  expect(Object.isFrozen(shard)).toBe(true);
  expect(Object.getPrototypeOf(shard)).toBe(Box.prototype);
  expect(box).toBeInstanceOf(Box);
  expect(box.get).toBe(Box.prototype.get);
  expect(Box.prototype.get.call(box)).toBe(42);
  expect(storage.has(box)).toBe(true);
});

test("rejects forged receivers, proxies and instances from other classes", () => {
  const { Box, storage } = createBox();
  const other = createBox();
  const box = new Box(42);
  for (const receiver of [
    Object.create(Box.prototype),
    Object.create(Object.getPrototypeOf(box)),
    Object.create(box),
    new Proxy(box, {}),
    new other.Box(42),
    other.storage.create(box, { value: 42 }),
  ]) {
    expect(storage.has(receiver)).toBe(false);
    expect(() => Box.prototype.get.call(receiver)).toThrow(TypeError);
  }
});

test("rewriting the constructor chain cannot intercept private storage or state", () => {
  const { Box } = createBox();
  const base = Object.getPrototypeOf(Box);
  const intercepted: unknown[] = [];
  Object.setPrototypeOf(
    Box,
    new Proxy(base, {
      construct(target, args, newTarget) {
        intercepted.push(...args);
        return Reflect.construct(target, args, newTarget);
      },
    }),
  );
  expect(new Box(42).get()).toBe(42);
  expect(intercepted).toEqual([]);
});

test("subclasses share their own shard without changing the parent prototype", () => {
  const { Box } = createBox();
  class Child extends Box<number> {
    override get() {
      return super.get() + 1;
    }
  }
  const first = new Child(1);
  const parent = new Box(2);
  const second = new Child(3);
  expect(first).toBeInstanceOf(Child);
  expect(first).toBeInstanceOf(Box);
  expect(parent).not.toBeInstanceOf(Child);
  expect(Object.getPrototypeOf(first)).toBe(Object.getPrototypeOf(second));
  expect([first.get(), parent.get(), second.get()]).toEqual([2, 2, 4]);
});

test("only older shards need a prototype lookup after rotation", () => {
  const { Box, storage } = createBox();
  const older = new Box(0);
  for (let i = 1; i < 2048; i++) new Box(i);
  const recent = new Box(2048);

  const lookup = vi.spyOn(Object, "getPrototypeOf");
  try {
    expect(older.get()).toBe(0);
    expect(storage.has(older)).toBe(true);
    expect(recent.get()).toBe(2048);
    expect(storage.has(recent)).toBe(true);
    const receivers = lookup.mock.calls.map(([receiver]) => receiver);
    expect(receivers).toContain(older);
    expect(receivers).not.toContain(recent);
  } finally {
    lookup.mockRestore();
  }
});

test("rotates after 2048 writes and keeps old instances readable", () => {
  const writes = new Map<object, number>();
  class ObservedWeakMap extends WeakMap<object, unknown> {
    override set(key: object, value: unknown) {
      // Count state writes separately from registrations of new prototypes.
      if (typeof value === "object" && value !== null && "value" in value) {
        writes.set(this, (writes.get(this) ?? 0) + 1);
      }
      return super.set(key, value);
    }
  }
  vi.stubGlobal("WeakMap", ObservedWeakMap);
  try {
    const { Box, storage } = createBox();
    const boxes = Array.from({ length: 4097 }, (_, i) => new Box(i));
    expect([...writes.values()]).toEqual([2048, 2048, 1]);
    const prototypes = boxes.map(Object.getPrototypeOf);
    expect(prototypes[0]).toBe(prototypes[2047]);
    expect(prototypes[0]).not.toBe(prototypes[2048]);
    expect(prototypes[2048]).toBe(prototypes[4095]);
    expect(new Set(prototypes).size).toBe(3);
    storage.read(boxes[0]).value = -1;
    expect(boxes.map((box) => box.get())).toEqual(
      boxes.map((_, i) => (i ? i : -1)),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
