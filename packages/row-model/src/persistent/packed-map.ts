import type { LocalRowModelInstrumentation } from "../diagnostics";
import type { PersistentMap } from "./persistent-map";
import { createPrivateStorage, type stateType } from "./private-storage";
import type { TransientMap } from "./transient";

type Key = string | number;
type Hash<K> = (key: K) => number;
const bucketSlots = 32 * 2;

// Candidate trees insert many IDs in one transient. Keep adjacent key/value
// pairs in the terminal node instead of allocating a leaf and tuple per ID.
interface Bucket<K, V> {
  edit: symbol;
  pairs: (K | V)[];
}
interface Branch<K, V> {
  edit: symbol;
  children: (Node<K, V> | undefined)[];
}
type Node<K, V> = Bucket<K, V> | Branch<K, V>;

function hashId(key: Key): number {
  if (typeof key === "number" && (key | 0) === key) return key;
  const text = String(key);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return hash;
}

function find<K extends Key, V>(bucket: Bucket<K, V>, key: K): number {
  const pairs = bucket.pairs;
  for (let i = 0; i < pairs.length; i += 2) {
    if (pairs[i] === key || (key !== key && pairs[i] !== pairs[i])) return i;
  }
  return -1;
}

// A split redistributes at most 32 existing pairs. Only the new insertion
// can overflow one of the resulting buckets.
function split<K extends Key, V>(
  bucket: Bucket<K, V>,
  shift: number,
  hash: Hash<K>,
  edit: symbol,
): Branch<K, V> {
  const pairs = bucket.pairs;
  const children: Bucket<K, V>[] = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const key = pairs[i] as K;
    const index = (hash(key) >>> shift) & 15;
    const child = (children[index] ??= { edit, pairs: [] });
    child.pairs.push(key, pairs[i + 1]);
  }
  return { edit, children };
}

function* entries<K extends Key, V>(
  node: Node<K, V> | undefined,
): IterableIterator<readonly [K, V]> {
  if (!node) return;
  if ("pairs" in node) {
    for (let i = 0; i < node.pairs.length; i += 2) {
      yield [node.pairs[i] as K, node.pairs[i + 1] as V];
    }
  } else {
    for (const child of node.children) if (child) yield* entries(child);
  }
}

interface MapData<K extends Key, V> {
  root: Node<K, V> | undefined;
  size: number;
  readonly hash: Hash<K>;
  readonly instrumentation: LocalRowModelInstrumentation | undefined;
}

interface DraftData<K extends Key, V> extends MapData<K, V> {
  readonly edit: symbol;
  frozen: PackedMap<K, V> | undefined;
}

function createDraftData<K extends Key, V>({
  root,
  size,
  hash,
  instrumentation,
}: MapData<K, V>): DraftData<K, V> {
  return {
    root,
    size,
    hash,
    instrumentation,
    edit: Symbol(),
    frozen: undefined,
  };
}

function lookupBucket<K extends Key, V>(
  node: Node<K, V> | undefined,
  hash: number,
) {
  let shift = 0;
  while (node && "children" in node) {
    node = node.children[(hash >>> shift) & 15];
    shift += 4;
  }
  return node;
}

function getValue<K extends Key, V>(
  { root, hash }: MapData<K, V>,
  receiver: object,
  key: K,
) {
  const bucket = lookupBucket(root, hash.call(receiver, key));
  if (!bucket) return undefined;
  const index = find(bucket, key);
  return index < 0 ? undefined : (bucket.pairs[index + 1] as V);
}

function hasKey<K extends Key, V>(
  { root, hash }: MapData<K, V>,
  receiver: object,
  key: K,
) {
  const bucket = lookupBucket(root, hash.call(receiver, key));
  return !!bucket && find(bucket, key) >= 0;
}

function assertEditable<K extends Key, V>(data: DraftData<K, V>) {
  if (data.frozen !== undefined) {
    throw new Error("Cannot mutate a frozen transient map.");
  }
}

function updateNode<K extends Key, V>(
  data: DraftData<K, V>,
  node: Node<K, V> | undefined,
  shift: number,
  hash: number,
  key: K,
  value: V | undefined,
  remove: boolean,
): Node<K, V> | undefined {
  const edit = data.edit;
  if (!node) {
    if (remove) return undefined;
    data.size++;
    return { edit, pairs: [key, value as V] };
  }
  if ("pairs" in node) {
    const index = find(node, key);
    if (index < 0) {
      if (remove) return node;
      // Only exact 32-bit collisions can exceed the limit. As in the
      // regular HAMT, scan those linearly instead of wrapping the shift.
      if (node.pairs.length === bucketSlots && shift < 32) {
        const branch = split(node, shift, data.hash, edit);
        // Rehashing existing keys can freeze the draft through a closure.
        assertEditable(data);
        return updateNode(data, branch, shift, hash, key, value, false);
      }
      data.size++;
    } else if (remove) {
      data.size--;
      if (node.pairs.length === 2) return undefined;
    } else if (Object.is(node.pairs[index + 1], value)) return node;
    if (node.edit !== edit) {
      if (data.instrumentation) data.instrumentation.work.hamtNodesCopied++;
      node = { edit, pairs: node.pairs.slice() };
    }
    if (remove) node.pairs.splice(index, 2);
    else if (index < 0) node.pairs.push(key, value as V);
    else node.pairs[index + 1] = value as V;
    return node;
  }
  const index = (hash >>> shift) & 15;
  const child = node.children[index];
  const next = updateNode(data, child, shift + 4, hash, key, value, remove);
  if (next === child) return node;
  if (node.edit !== edit) {
    if (data.instrumentation) data.instrumentation.work.hamtNodesCopied++;
    node = { edit, children: node.children.slice() };
  }
  node.children[index] = next;
  return !next && !node.children.some(Boolean) ? undefined : node;
}

function editDraft<K extends Key, V>(
  draft: PackedDraft<K, V>,
  key: K,
  value: V | undefined,
  remove: boolean,
) {
  const data = draftStorage.read(draft);
  assertEditable(data);
  const hash = data.hash.call(draft, key);
  // The callback can publish this draft before returning its hash.
  assertEditable(data);
  data.root = updateNode(data, data.root, 0, hash, key, value, remove);
}

const draftStorage = createPrivateStorage();

class PackedDraft<K extends Key, V> implements TransientMap<K, V> {
  declare readonly [stateType]: DraftData<K, V>;

  constructor(data: MapData<K, V>) {
    return draftStorage.create(this, createDraftData(data));
  }

  get size() {
    return draftStorage.read(this).size;
  }

  get(key: K) {
    return getValue(draftStorage.read(this), this, key);
  }

  has(key: K) {
    return hasKey(draftStorage.read(this), this, key);
  }

  entries() {
    return entries(draftStorage.read(this).root);
  }

  set(key: K, value: V) {
    editDraft(this, key, value, false);
    return this;
  }

  delete(key: K) {
    editDraft(this, key, undefined, true);
    return this;
  }

  freeze(): PackedMap<K, V> {
    const data = draftStorage.read(this);
    return (data.frozen ??= new PackedMap(data));
  }
}

function editMap<K extends Key, V>(
  map: PackedMap<K, V>,
  key: K,
  value: V | undefined,
  remove: boolean,
) {
  const data = createDraftData(mapStorage.read(map));
  const root = updateNode(
    data,
    data.root,
    0,
    data.hash.call(map, key),
    key,
    value,
    remove,
  );
  if (root === data.root) return map;
  data.root = root;
  return new PackedMap(data);
}

const mapStorage = createPrivateStorage();

export class PackedMap<K extends Key, V> implements PersistentMap<K, V> {
  declare readonly [stateType]: Readonly<MapData<K, V>>;

  constructor({ root, size, hash, instrumentation }: MapData<K, V>) {
    // Publish only the snapshot fields so the original draft can be collected.
    return mapStorage.create(this, { root, size, hash, instrumentation });
  }

  get size() {
    return mapStorage.read(this).size;
  }

  get(key: K) {
    return getValue(mapStorage.read(this), this, key);
  }

  has(key: K) {
    return hasKey(mapStorage.read(this), this, key);
  }

  entries() {
    return entries(mapStorage.read(this).root);
  }

  asTransient(): TransientMap<K, V> {
    return new PackedDraft(mapStorage.read(this));
  }

  instrument(instrumentation: LocalRowModelInstrumentation) {
    return new PackedMap({ ...mapStorage.read(this), instrumentation });
  }

  set(key: K, value: V): PersistentMap<K, V> {
    return editMap(this, key, value, false);
  }

  delete(key: K): PersistentMap<K, V> {
    return editMap(this, key, undefined, true);
  }
}

export function createPackedMap<K extends Key, V>(
  hash: Hash<K> = hashId,
): PersistentMap<K, V> {
  return new PackedMap<K, V>({
    hash,
    root: undefined,
    size: 0,
    instrumentation: undefined,
  });
}
