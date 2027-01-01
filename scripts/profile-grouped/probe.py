from pathlib import Path
p=Path('packages/core/dist/index.mjs')
s=p.read_text()
k="_checkPrivateRedeclaration(e, t), t.set(e, a);"
assert s.count(k)==1
p.write_text(s.replace(k,"""_checkPrivateRedeclaration(e,t);
const start = performance.now();
t.set(e,a);
const ms = performance.now()-start;
if(ms>4) console.log("FIELD_RESULT",JSON.stringify({name:e.constructor.name,ms,at:start}));"""))
