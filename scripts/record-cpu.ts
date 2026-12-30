import {PerformanceObserver} from "node:perf_hooks";
const events=[],gcs=[];
const po=new PerformanceObserver(l=>{for(const x of l.getEntries())gcs.push({start:x.startTime,end:x.startTime+x.duration,duration:x.duration,kind:x.detail.kind})});
po.observe({entryTypes:['gc']})
export async function idle(){
  console.log("Built",performance.now(),process.memoryUsage(),process.env.MODEL_IDLE);
  if(+process.env.MODEL_IDLE)await new Promise(r=>setTimeout(r,+process.env.MODEL_IDLE))
  console.log("Ready",performance.now(),process.memoryUsage())
}
export function trace(name,elapsed,turn){
 const end=performance.now()
 if(elapsed>5||end-turn>10) events.push({name,elapsed,turn,end});
}
process.once('beforeExit',()=>{po.disconnect();console.log("RESULT",JSON.stringify({idle:process.env.MODEL_IDLE, stalls:events.filter(e=>e.elapsed>5).map(e=>({...e,gc:gcs.filter(g=>g.start<=e.end && g.end>=e.turn)}))}))})
