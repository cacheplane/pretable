import type { LocalRowModelInstrumentation } from "../diagnostics";
import type { PersistentMap } from "./persistent-map";
import { TransientEditToken, type TransientMap } from "./transient";

type Key = string | number;
type Hash<K> = (key: K) => number;
const bucketSlots = 32 * 2;

// Candidate trees insert many IDs in one transient. Keep adjacent key/value
// pairs in the terminal node instead of allocating a leaf and tuple per ID.
interface Bucket<K, V> {
  edit: TransientEditToken;
  pairs: (K | V)[];
}
interface Branch<K, V> {
  edit: TransientEditToken;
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
  edit: TransientEditToken,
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

class PackedDraft<K extends Key, V> implements TransientMap<K, V> {
  readonly #edit = new TransientEditToken();
  readonly #hash: Hash<K>;
  readonly #instrumentation: LocalRowModelInstrumentation | undefined;
  #root: Node<K, V> | undefined;
  #size: number;
  #frozen?: PackedMap<K, V>;

  constructor(
    hash: Hash<K>,
    root?: Node<K, V>,
    size = 0,
    instrumentation?: LocalRowModelInstrumentation,
  ) {
    this.#hash = hash;
    this.#root = root;
    this.#size = size;
    this.#instrumentation = instrumentation;
  }

  get size() {
    return this.#size;
  }

  #bucket(key: K) {
    let node = this.#root;
    const hash = this.#hash(key);
    let shift = 0;
    while (node && "children" in node) {
      node = node.children[(hash >>> shift) & 15];
      shift += 4;
    }
    return node;
  }

  get(key: K) {
    const bucket = this.#bucket(key);
    if (!bucket) return undefined;
    const index = find(bucket, key);
    return index < 0 ? undefined : (bucket.pairs[index + 1] as V);
  }

  has(key: K) {
    const bucket = this.#bucket(key);
    return !!bucket && find(bucket, key) >= 0;
  }

  entries() {
    return entries(this.#root);
  }

  set(key: K, value: V) {
    this.#edit.assertEditable();
    this.#root = this.#update(
      this.#root,
      0,
      this.#hash(key),
      key,
      value,
      false,
    );
    return this;
  }

  delete(key: K) {
    this.#edit.assertEditable();
    this.#root = this.#update(
      this.#root,
      0,
      this.#hash(key),
      key,
      undefined,
      true,
    );
    return this;
  }

  #update(
    node: Node<K, V> | undefined,
    shift: number,
    hash: number,
    key: K,
    value: V | undefined,
    remove: boolean,
  ): Node<K, V> | undefined {
    const edit = this.#edit;
    if (!node) {
      if (remove) return undefined;
      this.#size++;
      return { edit, pairs: [key, value as V] };
    }
    if ("pairs" in node) {
      const index = find(node, key);
      if (index < 0) {
        if (remove) return node;
        // Only exact 32-bit collisions can exceed the limit. As in the
        // regular HAMT, scan those linearly instead of wrapping the shift.
        if (node.pairs.length === bucketSlots && shift < 32) {
          return this.#update(
            split(node, shift, this.#hash, edit),
            shift,
            hash,
            key,
            value,
            false,
          );
        }
        this.#size++;
      } else if (remove) {
        this.#size--;
        if (node.pairs.length === 2) return undefined;
      } else if (Object.is(node.pairs[index + 1], value)) return node;
      if (node.edit !== edit) {
        if (this.#instrumentation) this.#instrumentation.work.hamtNodesCopied++;
        node = { edit, pairs: node.pairs.slice() };
      }
      if (remove) node.pairs.splice(index, 2);
      else if (index < 0) node.pairs.push(key, value as V);
      else node.pairs[index + 1] = value as V;
      return node;
    }
    const index = (hash >>> shift) & 15;
    const child = node.children[index];
    const next = this.#update(child, shift + 4, hash, key, value, remove);
    if (next === child) return node;
    if (node.edit !== edit) {
      if (this.#instrumentation) this.#instrumentation.work.hamtNodesCopied++;
      node = { edit, children: node.children.slice() };
    }
    node.children[index] = next;
    return !next && !node.children.some(Boolean) ? undefined : node;
  }

  fork(instrumentation = this.#instrumentation) {
    return new PackedDraft(this.#hash, this.#root, this.#size, instrumentation);
  }

  sharesRoot(other: PackedDraft<K, V>) {
    return this.#root === other.#root;
  }

  freeze() {
    this.#edit.freeze();
    return (this.#frozen ??= new PackedMap(this));
  }
}

// The frozen draft owns only its root and edit token. Forks copy paths on
// first write and never link to the map or draft they came from.
export class PackedMap<K extends Key, V> implements PersistentMap<K, V> {
  readonly #source: PackedDraft<K, V>;
  constructor(source: PackedDraft<K, V>) {
    this.#source = source;
  }
  get size() {
    return this.#source.size;
  }
  get(key: K) {
    return this.#source.get(key);
  }
  has(key: K) {
    return this.#source.has(key);
  }
  entries() {
    return this.#source.entries();
  }
  asTransient() {
    return this.#source.fork();
  }
  instrument(instrumentation: LocalRowModelInstrumentation) {
    return this.#source.fork(instrumentation).freeze();
  }
  set(key: K, value: V): PersistentMap<K, V> {
    const draft = this.asTransient().set(key, value);
    return draft.sharesRoot(this.#source) ? this : draft.freeze();
  }
  delete(key: K): PersistentMap<K, V> {
    const draft = this.asTransient().delete(key);
    return draft.sharesRoot(this.#source) ? this : draft.freeze();
  }
}

export function createPackedMap<K extends Key, V>(
  hash: Hash<K> = hashId,
): PersistentMap<K, V> {
  return new PackedDraft<K, V>(hash).freeze();
}
