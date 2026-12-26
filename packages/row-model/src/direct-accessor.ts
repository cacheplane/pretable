// A presentation change can recreate a helper column. Track the reader
// itself because spreading a column can replace its accessor while retaining
// accessorKey. Discarded columns and their keys must remain collectible.
const propertyKeys = new WeakMap<object, string>();

export function directAccessor<TRow extends object>(id: string) {
  const read = (row: TRow) => (row as Record<string, unknown>)[id];
  propertyKeys.set(read, id);
  return read;
}

export function isDirectAccessor(id: string, accessor: unknown): boolean {
  return typeof accessor === "function" && propertyKeys.get(accessor) === id;
}

export function sameAccessor(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "function" || typeof right !== "function") return false;
  const key = propertyKeys.get(left);
  return key !== undefined && key === propertyKeys.get(right);
}
