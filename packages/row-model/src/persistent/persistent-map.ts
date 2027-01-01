import { PackedMap } from "./packed-map";
import { createPrivateStorage, type stateType } from "./private-storage";
import type { TransientMap } from "./transient";
import type { LocalRowModelInstrumentation } from "../diagnostics";

type MapKey = string | number;
type HashFunction<K extends MapKey> = (key: K) => number;
type Entry<K extends MapKey, V> = [key: K, value: V];
const inspectPersistentPath = Symbol("inspectPersistentPath");
const inspectTransientPath = Symbol("inspectTransientPath");
const attachInstrumentation = Symbol("attachInstrumentation");

// A fresh symbol identifies one draft without retaining it through frozen
// nodes. Persistent writes use null and always copy the affected path.
type EditOwner = symbol | null;

interface LeafNode<K extends MapKey, V> {
  readonly kind: "leaf";
  readonly edit: EditOwner;
  readonly hash: number;
  entries: Array<Entry<K, V>>;
}

interface BranchNode<K extends MapKey, V> {
  readonly kind: "branch";
  readonly edit: EditOwner;
  bitmap: number;
  children: Array<Node<K, V>>;
}

type Node<K extends MapKey, V> = LeafNode<K, V> | BranchNode<K, V>;

interface Change<K extends MapKey, V> {
  readonly node: Node<K, V> | null;
  readonly changed: boolean;
  readonly sizeDelta: -1 | 0 | 1;
}

export interface PersistentMap<K extends MapKey, V> {
  readonly size: number;
  get(key: K): V | undefined;
  has(key: K): boolean;
  set(key: K, value: V): PersistentMap<K, V>;
  delete(key: K): PersistentMap<K, V>;
  asTransient(): TransientMap<K, V>;
  entries(): IterableIterator<readonly [K, V]>;
}

function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function hashKey(key: MapKey): number {
  return hashString(typeof key === "string" ? `s:${key}` : `n:${String(key)}`);
}

function sameKey(left: MapKey, right: MapKey): boolean {
  return left === right || (left !== left && right !== right);
}

function fragment(hash: number, shift: number): number {
  return (hash >>> shift) & 0b1_1111;
}

function bitPosition(hash: number, shift: number): number {
  return 1 << fragment(hash, shift);
}

function populationCount(value: number): number {
  let remaining = value >>> 0;
  remaining -= (remaining >>> 1) & 0x55555555;
  remaining = (remaining & 0x33333333) + ((remaining >>> 2) & 0x33333333);
  return (((remaining + (remaining >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function childIndex(bitmap: number, bit: number): number {
  return populationCount(bitmap & (bit - 1));
}

function createLeaf<K extends MapKey, V>(
  edit: EditOwner,
  hash: number,
  key: K,
  value: V,
): LeafNode<K, V> {
  return { kind: "leaf", edit, hash, entries: [[key, value]] };
}

function editableLeaf<K extends MapKey, V>(
  node: LeafNode<K, V>,
  edit: EditOwner,
  instrumentation: LocalRowModelInstrumentation | undefined,
): LeafNode<K, V> {
  if (edit !== null && node.edit === edit) return node;
  if (instrumentation !== undefined) instrumentation.work.hamtNodesCopied += 1;
  return { ...node, edit, entries: node.entries.slice() };
}

function editableBranch<K extends MapKey, V>(
  node: BranchNode<K, V>,
  edit: EditOwner,
  instrumentation: LocalRowModelInstrumentation | undefined,
): BranchNode<K, V> {
  if (edit !== null && node.edit === edit) return node;
  if (instrumentation !== undefined) instrumentation.work.hamtNodesCopied += 1;
  return { ...node, edit, children: node.children.slice() };
}

function mergeLeaves<K extends MapKey, V>(
  shift: number,
  left: LeafNode<K, V>,
  right: LeafNode<K, V>,
  edit: EditOwner,
): BranchNode<K, V> {
  const leftBit = bitPosition(left.hash, shift);
  const rightBit = bitPosition(right.hash, shift);

  if (leftBit === rightBit) {
    return {
      kind: "branch",
      edit,
      bitmap: leftBit,
      children: [mergeLeaves(shift + 5, left, right, edit)],
    };
  }

  return {
    kind: "branch",
    edit,
    bitmap: leftBit | rightBit,
    children: leftBit >>> 0 < rightBit >>> 0 ? [left, right] : [right, left],
  };
}

function setNode<K extends MapKey, V>(
  node: Node<K, V> | null,
  shift: number,
  hash: number,
  key: K,
  value: V,
  edit: EditOwner,
  instrumentation: LocalRowModelInstrumentation | undefined,
): Change<K, V> {
  if (node === null) {
    return {
      node: createLeaf(edit, hash, key, value),
      changed: true,
      sizeDelta: 1,
    };
  }

  if (node.kind === "leaf") {
    if (node.hash !== hash) {
      return {
        node: mergeLeaves(
          shift,
          node,
          createLeaf(edit, hash, key, value),
          edit,
        ),
        changed: true,
        sizeDelta: 1,
      };
    }

    const entryIndex = node.entries.findIndex(([entryKey]) =>
      sameKey(entryKey, key),
    );
    if (entryIndex >= 0) {
      if (Object.is(node.entries[entryIndex]![1], value)) {
        return { node, changed: false, sizeDelta: 0 };
      }
      const updated = editableLeaf(node, edit, instrumentation);
      updated.entries[entryIndex] = [key, value];
      return { node: updated, changed: true, sizeDelta: 0 };
    }

    const updated = editableLeaf(node, edit, instrumentation);
    updated.entries.push([key, value]);
    return { node: updated, changed: true, sizeDelta: 1 };
  }

  const bit = bitPosition(hash, shift);
  const index = childIndex(node.bitmap, bit);
  if ((node.bitmap & bit) === 0) {
    const updated = editableBranch(node, edit, instrumentation);
    updated.bitmap |= bit;
    updated.children.splice(index, 0, createLeaf(edit, hash, key, value));
    return { node: updated, changed: true, sizeDelta: 1 };
  }

  const childChange = setNode(
    node.children[index]!,
    shift + 5,
    hash,
    key,
    value,
    edit,
    instrumentation,
  );
  if (!childChange.changed) return { node, changed: false, sizeDelta: 0 };

  const updated = editableBranch(node, edit, instrumentation);
  updated.children[index] = childChange.node!;
  return {
    node: updated,
    changed: true,
    sizeDelta: childChange.sizeDelta,
  };
}

function deleteNode<K extends MapKey, V>(
  node: Node<K, V> | null,
  shift: number,
  hash: number,
  key: K,
  edit: EditOwner,
  instrumentation: LocalRowModelInstrumentation | undefined,
): Change<K, V> {
  if (node === null) return { node, changed: false, sizeDelta: 0 };

  if (node.kind === "leaf") {
    if (node.hash !== hash) return { node, changed: false, sizeDelta: 0 };
    const entryIndex = node.entries.findIndex(([entryKey]) =>
      sameKey(entryKey, key),
    );
    if (entryIndex < 0) return { node, changed: false, sizeDelta: 0 };
    if (node.entries.length === 1) {
      return { node: null, changed: true, sizeDelta: -1 };
    }

    const updated = editableLeaf(node, edit, instrumentation);
    updated.entries.splice(entryIndex, 1);
    return { node: updated, changed: true, sizeDelta: -1 };
  }

  const bit = bitPosition(hash, shift);
  if ((node.bitmap & bit) === 0) {
    return { node, changed: false, sizeDelta: 0 };
  }

  const index = childIndex(node.bitmap, bit);
  const childChange = deleteNode(
    node.children[index]!,
    shift + 5,
    hash,
    key,
    edit,
    instrumentation,
  );
  if (!childChange.changed) return { node, changed: false, sizeDelta: 0 };

  const updated = editableBranch(node, edit, instrumentation);
  if (childChange.node === null) {
    updated.bitmap &= ~bit;
    updated.children.splice(index, 1);
    if (updated.children.length === 0) {
      return { node: null, changed: true, sizeDelta: -1 };
    }
  } else {
    updated.children[index] = childChange.node;
  }
  if (updated.children.length === 1 && updated.children[0]!.kind === "leaf") {
    return { node: updated.children[0]!, changed: true, sizeDelta: -1 };
  }
  return { node: updated, changed: true, sizeDelta: -1 };
}

function lookupEntry<K extends MapKey, V>(
  root: Node<K, V> | null,
  hash: number,
  key: K,
): Entry<K, V> | undefined {
  let node = root;
  let shift = 0;
  while (node !== null) {
    if (node.kind === "leaf") {
      if (node.hash !== hash) return undefined;
      return node.entries.find(([entryKey]) => sameKey(entryKey, key));
    }
    const bit = bitPosition(hash, shift);
    if ((node.bitmap & bit) === 0) return undefined;
    node = node.children[childIndex(node.bitmap, bit)]!;
    shift += 5;
  }
  return undefined;
}

function nodePath<K extends MapKey, V>(
  root: Node<K, V> | null,
  hash: number,
): readonly object[] {
  const path: object[] = [];
  let node = root;
  let shift = 0;
  while (node !== null) {
    path.push(node);
    if (node.kind === "leaf") break;
    const bit = bitPosition(hash, shift);
    if ((node.bitmap & bit) === 0) break;
    node = node.children[childIndex(node.bitmap, bit)]!;
    shift += 5;
  }
  return path;
}

/**
 * Pre-order walk over an EXPLICIT stack, for the same reason the order-
 * statistic tree's walk uses one: `yield*` delegation routes every element
 * through one generator frame per trie level on its way out, so the cost of a
 * full walk scales with depth as well as size. The order-statistic tree
 * measured 30.04ms → 1.77ms at 50,000 entries on exactly this change; a
 * 32-way trie is shallower, so the win is smaller, but the shape is the same
 * mistake. Children are pushed in reverse so they pop in bitmap order —
 * iteration order is unspecified but must stay stable run to run.
 */
function* iterateEntries<K extends MapKey, V>(
  node: Node<K, V> | null,
): IterableIterator<readonly [K, V]> {
  if (node === null) return;
  const pending: Node<K, V>[] = [node];
  for (;;) {
    const visited = pending.pop();
    if (visited === undefined) return;
    if (visited.kind === "leaf") {
      for (const [key, value] of visited.entries) yield [key, value] as const;
      continue;
    }
    for (let index = visited.children.length - 1; index >= 0; index -= 1) {
      const child = visited.children[index];
      if (child !== undefined) pending.push(child);
    }
  }
}

const mapStorage = createPrivateStorage();

class PersistentHashMap<K extends MapKey, V> implements PersistentMap<K, V> {
  declare readonly [stateType]: {
    readonly size: number;
    readonly root: Node<K, V> | null;
    readonly hash: HashFunction<K>;
    readonly instrumentation: LocalRowModelInstrumentation | undefined;
  };

  constructor(
    size: number,
    root: Node<K, V> | null,
    hash: HashFunction<K>,
    instrumentation?: LocalRowModelInstrumentation,
  ) {
    return mapStorage.create(this, { size, root, hash, instrumentation });
  }

  get size(): number {
    return mapStorage.read(this).size;
  }

  get(key: K): V | undefined {
    const { root, hash } = mapStorage.read(this);
    return lookupEntry(root, hash.call(this, key) >>> 0, key)?.[1];
  }

  has(key: K): boolean {
    const { root, hash } = mapStorage.read(this);
    return lookupEntry(root, hash.call(this, key) >>> 0, key) !== undefined;
  }

  set(key: K, value: V): PersistentMap<K, V> {
    const { size, root, hash, instrumentation } = mapStorage.read(this);
    const change = setNode(
      root,
      0,
      hash.call(this, key) >>> 0,
      key,
      value,
      null,
      instrumentation,
    );
    if (!change.changed) return this;
    return new PersistentHashMap(
      size + change.sizeDelta,
      change.node,
      hash,
      instrumentation,
    );
  }

  delete(key: K): PersistentMap<K, V> {
    const { size, root, hash, instrumentation } = mapStorage.read(this);
    const change = deleteNode(
      root,
      0,
      hash.call(this, key) >>> 0,
      key,
      null,
      instrumentation,
    );
    if (!change.changed) return this;
    return new PersistentHashMap(
      size + change.sizeDelta,
      change.node,
      hash,
      instrumentation,
    );
  }

  asTransient(): TransientMap<K, V> {
    const { size, root, hash, instrumentation } = mapStorage.read(this);
    return new TransientHashMap(size, root, hash, instrumentation);
  }

  entries(): IterableIterator<readonly [K, V]> {
    return iterateEntries(mapStorage.read(this).root);
  }

  [inspectPersistentPath](key: K): readonly object[] {
    const { root, hash } = mapStorage.read(this);
    return nodePath(root, hash.call(this, key) >>> 0);
  }

  [attachInstrumentation](instrumentation: LocalRowModelInstrumentation) {
    const { size, root, hash } = mapStorage.read(this);
    return new PersistentHashMap(size, root, hash, instrumentation);
  }
}

const transientMapStorage = createPrivateStorage();

class TransientHashMap<K extends MapKey, V> implements TransientMap<K, V> {
  declare readonly [stateType]: {
    size: number;
    root: Node<K, V> | null;
    readonly hash: HashFunction<K>;
    readonly edit: symbol;
    readonly instrumentation: LocalRowModelInstrumentation | undefined;
    frozen: PersistentMap<K, V> | undefined;
  };

  constructor(
    size: number,
    root: Node<K, V> | null,
    hash: HashFunction<K>,
    instrumentation?: LocalRowModelInstrumentation,
  ) {
    return transientMapStorage.create(this, {
      size,
      root,
      hash,
      edit: Symbol(),
      instrumentation,
      frozen: undefined,
    });
  }

  get size(): number {
    return transientMapStorage.read(this).size;
  }

  get(key: K): V | undefined {
    const { root, hash } = transientMapStorage.read(this);
    return lookupEntry(root, hash.call(this, key) >>> 0, key)?.[1];
  }

  has(key: K): boolean {
    const { root, hash } = transientMapStorage.read(this);
    return lookupEntry(root, hash.call(this, key) >>> 0, key) !== undefined;
  }

  set(key: K, value: V): this {
    const data = transientMapStorage.read(this);
    if (data.frozen !== undefined) {
      throw new Error("Cannot mutate a frozen transient map.");
    }
    const change = setNode(
      data.root,
      0,
      data.hash.call(this, key) >>> 0,
      key,
      value,
      data.edit,
      data.instrumentation,
    );
    data.root = change.node;
    data.size += change.sizeDelta;
    return this;
  }

  delete(key: K): this {
    const data = transientMapStorage.read(this);
    if (data.frozen !== undefined) {
      throw new Error("Cannot mutate a frozen transient map.");
    }
    const change = deleteNode(
      data.root,
      0,
      data.hash.call(this, key) >>> 0,
      key,
      data.edit,
      data.instrumentation,
    );
    data.root = change.node;
    data.size += change.sizeDelta;
    return this;
  }

  freeze(): PersistentMap<K, V> {
    const data = transientMapStorage.read(this);
    if (data.frozen !== undefined) return data.frozen;
    data.frozen = new PersistentHashMap(
      data.size,
      data.root,
      data.hash,
      data.instrumentation,
    );
    return data.frozen;
  }

  entries(): IterableIterator<readonly [K, V]> {
    return iterateEntries(transientMapStorage.read(this).root);
  }

  [inspectTransientPath](key: K): readonly object[] {
    const { root, hash } = transientMapStorage.read(this);
    return nodePath(root, hash.call(this, key) >>> 0);
  }
}

export function createPersistentMap<K extends MapKey, V>(): PersistentMap<
  K,
  V
> {
  return new PersistentHashMap<K, V>(0, null, hashKey);
}

export function instrumentPersistentMap<K extends MapKey, V>(
  map: PersistentMap<K, V>,
  instrumentation: LocalRowModelInstrumentation | undefined,
): PersistentMap<K, V> {
  if (instrumentation === undefined) return map;
  if (map instanceof PackedMap) return map.instrument(instrumentation);
  if (!(map instanceof PersistentHashMap)) {
    throw new TypeError(
      "Instrumentation requires a map created by this module.",
    );
  }
  return map[attachInstrumentation](instrumentation);
}

export function createPersistentMapForTesting<K extends MapKey, V>(
  hash: HashFunction<K>,
): PersistentMap<K, V> {
  return new PersistentHashMap(0, null, hash);
}

export function getPersistentMapPathForTesting<K extends MapKey, V>(
  map: PersistentMap<K, V>,
  key: K,
): readonly object[] {
  if (!(map instanceof PersistentHashMap)) {
    throw new TypeError("Diagnostics require a map created by this module.");
  }

  return map[inspectPersistentPath](key);
}

export function getTransientMapPathForTesting<K extends MapKey, V>(
  map: TransientMap<K, V>,
  key: K,
): readonly object[] {
  if (!(map instanceof TransientHashMap)) {
    throw new TypeError("Diagnostics require a map created by this module.");
  }
  return map[inspectTransientPath](key);
}
