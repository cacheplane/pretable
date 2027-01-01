from pathlib import Path
p=Path('packages/row-model/src/compiled-query.ts')
s=p.read_text().replace('import { PretableRowModelError }','import { isPretableGroupKey, PretableRowModelError }')
i=s.index('    const groupPath =')
j=s.index('    return this.#finalizeMetadata',i)
s=s[:i]+'    const groupPath = this.#path(valueOf);\n'+s[j:]
i=s.index('  evaluate<TRowId',s.index('class CompiledQueryPlan'))
s=s[:i]+'''  readonly #paths: (readonly CompiledGroupKey<TColumns>[])[] = [];
  #path(valueOf:(columnId:string)=>unknown):readonly CompiledGroupKey<TColumns>[] {
    const groups = this.#runtimeQuery.rowGroups;
    if(!groups.length)return EMPTY_ROW_LIST;
    const paths = this.#paths;
    outer: for(const path of paths) {
      for (let i=0;i<groups.length;i++) if(!Object.is(path[i]!.value,valueOf(groups[i]!.columnId)))continue outer;
      return path;
    }
    let reusable=true;
    const path=Object.freeze(groups.map(({columnId})=>{
      const value = valueOf(columnId);
      if(!isPretableGroupKey(value))reusable=false;
      return Object.freeze({columnId,value});
    })) as readonly CompiledGroupKey<TColumns>[];
    if(reusable){if(paths.length===2)paths.shift();paths.push(path);}
    return path;
  }
''' +s[i:]
p.write_text(s)
