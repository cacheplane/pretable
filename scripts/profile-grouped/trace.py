import json,os,sys
from pathlib import Path
from collections import Counter
d=Path(os.environ["RESULTS"])
bounds=json.loads((d/"bounds.json").read_text())
events=json.loads((d/"trace.json").read_text())["traceEvents"]
main=next(e['tid'] for e in events if e['name']=='V8.DeserializeIsolate' or e['name']=='V8.DeserializeContext')
events=[e for e in events if e['tid']==main and 'GC' in e['name'] and e.get('dur',0)>0]
assert events
phases=bounds['boundaries']+[['done',bounds['end']]]
stats={}
for (phase,start),(_,end) in zip(phases,phases[1:]):
 gcs=sorted((e['ts'],-e['dur'],e['name']) for e in events if start<=e['ts']<end)
 last=total=0
 kinds=Counter()
 for t,v,name in gcs:
  overlap=max(0,t-v-max(t,last))
  kinds[name]+=overlap
  total+=overlap
  last=max(last,t-v)
 stats[phase]=[round(total/1000,1),[(k,round(v/1000,1)) for k,v in kinds.most_common(4)]]
slow=[]
for x in bounds['slow']:
 if x['cpu']<=8 and x['ms']<=8: continue
 start=bounds['origin']+x['start']*1000
 end=start+x['ms']*1000
 v,name=max([(min(e["ts"]+e["dur"],end)-max(start,e["ts"]),e['name']) for e in events if e["ts"]<end and e["ts"]+e['dur']>start] or [(0,"-")])
 slow.append([x['phase'],round(x['cpu'],2),round(x['ms'],2),name,round(v/1000,2)])
print("V8_RESULT",json.dumps(dict(shape=os.environ['SHAPE'],builder=sys.argv[1],passId=os.environ['PASS'],stats=stats,slow=slow)))