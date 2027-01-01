from pathlib import Path
p=Path("packages/row-model/src/persistent/private-storage.ts")
s=p.read_text().replace("  const current =", "  let newest: WeakMap<object, object> | undefined;\n  const current =").replace("        current.set(parent, shard);","        newest = shard.states;\n        current.set(parent, shard);").replace("const state = tables.get", "const state = newest?.get(instance) ?? tables.get")
assert "newest?.get(instance)" in s
p.write_text(s)
