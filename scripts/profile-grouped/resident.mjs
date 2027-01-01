import assert from "node:assert/strict";
import { setImmediate as next } from "node:timers/promises";
import { resolve } from "node:path";
const {createColumnHelper,prepareLocalRowModel,createLocalRowModel}=await import(resolve("packages/core/dist/index.mjs"));
const [shape,version,size,mode] = process.argv.slice(2);
const custom=shape==="custom", flat=shape==="flat", shuffled=shape==="shuffled", many=shape==="many";
const c=createColumnHelper(), n=Number(size), pass=Number(process.env.PASS);
const rows=Array.from({length:n},(_,i)=>{
  const id=shuffled?(i*65537)%n:i;
  return {id, market:id%2?"West":"East",desk:shape==="single"?id:shuffled?Math.floor(id/8):many?Math.floor(id/16):id%32, held:id%7===1};
});
const aggregate=custom?{init:()=>0,accumulate:(s,v)=>s+v,merge:(a,b)=>a+b,finalize:s=>s}: "sum";
const options={rows:[...rows],columns:[c.accessor("market",{type:"text"}),c.accessor("desk",{type:"number"}),c.accessor("id",{type:"number",...(flat?{}:{aggregate})})],query:{filters:[],sort:[],rowGroups:flat?[]:shuffled?[{columnId:"desk"}]:[{columnId:"market"},{columnId:"desk"}]},initialExpansion:{kind:"collapsed"}};
globalThis.retained={rows,options};
async function sample(){
  for(let i=0;i<3;i++){await next();global.gc();}
  const {heapUsed,arrayBuffers}=process.memoryUsage();
  return [heapUsed,arrayBuffers];
}
const [start,buffers]=await sample();
const t=performance.now();
const model=mode==="prepare"?await prepareLocalRowModel(options):createLocalRowModel(options);
const ms=performance.now()-t;
globalThis.retained.model=model;
const [end,after]=await sample();
const snap=model.getState().snapshot;
assert.equal(snap.visibleRowCount,flat?n:shuffled?n/8:2);
assert.equal(snap.ɵgroupSelection.total(),n);
if(!flat&&!shuffled) assert.equal(snap.range(0,2).reduce((a,x)=>a+x.aggregates.id,0),n*(n-1)/2);
console.log("RESIDENT_RESULT",JSON.stringify({version,pass,shape,mode,n,ms:Math.round(ms),heapMiB:(end-start)/1048576,arrayBufferDelta:after-buffers}));
model.dispose();
