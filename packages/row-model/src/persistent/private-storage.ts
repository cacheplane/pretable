const shardSize = 2048;

interface Shard {
  readonly prototype: object;
  readonly states: WeakMap<object, object>;
  count: number;
}

// Carry the state type without emitting an instance field.
export declare const stateType: unique symbol;
interface Stored<T extends object> {
  readonly [stateType]: T;
}

/**
 * Keep one storage object private to each class. Downlevel #fields put every
 * instance in a single WeakMap, whose rehash can exceed a preparation slice.
 * An empty shared prototype selects a small table without exposing it.
 *
 * Return create(this, state) from the constructor. It returns a new wrapper,
 * so these classes must keep all instance fields in the supplied state.
 */
export function createPrivateStorage() {
  // Weak keys let subclasses disappear. After rotation, only live instances
  // (or someone holding their prototype) keep the old table reachable.
  const current = new WeakMap<object, Shard>();
  const tables = new WeakMap<object, WeakMap<object, object>>();
  // Cache only the newest table so its prototype can still be collected.
  let newest: WeakMap<object, object> | undefined;

  return {
    create<I extends Stored<object>>(
      instance: I,
      state: I[typeof stateType],
    ): I {
      const parent = Object.getPrototypeOf(instance);
      let shard = current.get(parent);
      if (!shard || shard.count === shardSize) {
        shard = {
          prototype: Object.freeze(Object.create(parent)),
          states: new WeakMap(),
          count: 0,
        };
        current.set(parent, shard);
        tables.set(shard.prototype, shard.states);
        newest = shard.states;
      }
      const wrapper = Object.create(shard.prototype);
      shard.states.set(wrapper, state);
      shard.count++;
      return wrapper;
    },
    read<T extends object>(instance: Stored<T>): T {
      const state =
        newest?.get(instance) ??
        tables.get(Object.getPrototypeOf(instance))?.get(instance);
      if (!state) throw new TypeError("Invalid private storage receiver.");
      return state as T;
    },
    has(instance: object) {
      return (
        newest?.has(instance) ||
        (tables.get(Object.getPrototypeOf(instance))?.has(instance) ?? false)
      );
    },
  };
}
