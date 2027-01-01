import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
const {createLocalRowModel,createColumnHelper}=await import(resolve("packages/core/dist/index.mjs"));
const names=new Set(["PackedMap","PackedDraft","PersistentHashMap","TransientHashMap","PersistentOrderStatisticTree","TransientOrderStatisticTreeImpl","ScalarAggregateCell","TransientScalarAggregateCell"]);
const instances=[], tables=[];
function build(){
 const original=WeakMap.prototype.set;
 const c=createColumnHelper(),rows=Array.from({length:12500},(_,id)=>({id,key:id,cost:id}));
 const refs=[new WeakRef(rows[10])];
 let model;
 try{
  WeakMap.prototype.set=function(key,value){
    if(names.has(key?.constructor?.name) && key!==key.constructor.prototype){
      if(value instanceof WeakMap) tables.push(new WeakRef(value));
      else instances.push(new WeakRef(key));
    }
    return original.call(this,key,value);
  };
  model=createLocalRowModel({rows,columns:[c.accessor("key",{type:"number"}),c.accessor("cost",{type:"number",aggregate:"sum"})],query:{filters:[],sort:[],rowGroups:[{columnId:"key"}]}});
 }finally{WeakMap.prototype.set=original;}
 refs.push(new WeakRef(model));model.dispose();return refs;
}
const refs=build();
assert(instances.length>=6*12500);assert(tables.length>=36);
for(let i=0;i<8;i++){await tick();global.gc();}
const live=xs=>xs.filter(x=>x.deref()!==undefined).length;
console.log("TEARDOWN_RESULT",JSON.stringify({tables:tables.length,instances:instances.length,liveTables:live(tables),liveInstances:live(instances),liveModelOrRow:live(refs)}));
assert.equal(live(refs),0);assert.ok(live(tables)<=8);assert.equal(live(instances),0);
