import {dashboardSchemas,type DashboardResponse,type DashboardView} from '@nightguard/contracts';

type EventRow=DashboardResponse<'events'>['events'][number];
export type Feed={
  overview:DashboardResponse<'overview'>;
  runs:DashboardResponse<'runs'>['runs'];
  current?:DashboardResponse<'run'>;
  events:EventRow[];
  findings:DashboardResponse<'findings'>['findings'];
  evidence?:DashboardResponse<'task'>[];
  report?:DashboardResponse<'report'>;
};

export async function refresh(signal:AbortSignal,selected:string,previous?:Feed,details=false,source?:'live'|'rehearsal'):Promise<Feed>{
  async function read<K extends DashboardView>(key:K,path:string):Promise<DashboardResponse<K>>{
    const response=await fetch('/api/v1/'+(source?source+'/':'')+path,{signal,cache:'no-store'});
    if(!response.ok)throw Error(response.status===503?'Unavailable':'Disconnected');
    return dashboardSchemas[key].parse(await response.json()) as DashboardResponse<K>;
  }
  const overview=await read('overview','overview');
  if(source && (overview.source!==source || overview.branch!==(source==='live'?'main':'rehearsal/quantity-import')))
    throw Error('Source changed');
  function scoped<T extends {source:string;branch:string}>(data:T){
    if(data.source!==overview.source||data.branch!==overview.branch)throw Error('Source changed');
    return data;
  }
  async function pages<K extends 'runs'|'events'|'findings'|'report'>(
    key:K,path:string,accept:(page:DashboardResponse<K>)=>void,after=0){
    for(;;){
      const page=scoped(await read(key,path+'?limit=100&after='+after));
      accept(page);
      if(!page.hasMore)return;
      if(page.nextCursor<=after)throw Error('Invalid cursor');
      after=page.nextCursor;
    }
  }
  const runs:Feed['runs']=[];
  await pages('runs','runs',p=>runs.push(...p.runs));
  const id=selected||overview.activeRunId||overview.latestRunId;
  const result:Feed={overview,runs:runs.reverse(),events:[],findings:[]};
  if(!id)return result;
  if(!runs.some(r=>r.id===id))throw Error('Run unavailable');
  const path='runs/'+encodeURIComponent(id);
  const current=scoped(await read('run',path));
  if(current.run.id!==id)throw Error('Run changed');
  result.current=current;
  const prior=previous?.current?.run;
  if(prior?.id===id && previous?.overview.source===overview.source &&
     prior.startedAt===current.run.startedAt && prior.lastSeq<=current.run.lastSeq)
    result.events=previous.events.slice();
  let cursor=result.events.at(-1)?.seq??0;
  if(cursor<current.run.lastSeq){
    await pages('events',path+'/events',p=>{
      if(p.runId!==id)throw Error('Unexpected timeline');
      for(const e of p.events){
        if(e.seq>cursor && e.seq<=current.run.lastSeq){
          result.events.push(e);
          cursor=e.seq;
        }
      }
    },cursor);
    if(cursor!==current.run.lastSeq)throw Error('Incomplete timeline');
  }
  await pages('findings',path+'/findings',p=>{
    if(p.runId!==id||p.scan?.revision!==current.scan?.revision)throw Error('Scan changed');
    result.findings.push(...p.findings);
  });
  await pages('report',path+'/report',p=>{
    if(p.run.id!==id||p.run.version!==current.run.version)throw Error('Shift changed');
    if(result.report)result.report.tasks.push(...p.tasks);
    else result.report=p;
  });
  if(details||source==='rehearsal'){
    result.evidence=[];
    for(const summary of result.report?.tasks??[]){
      let detail:DashboardResponse<'task'>;
      try{detail=scoped(await read('task','tasks/'+summary.id));}
      catch(error){if(signal.aborted)throw error;continue;}
      const t=detail.task;
      if(t.id===summary.id && t.issue===summary.issue && t.baseline===summary.baseline &&
        t.candidate===summary.candidate && t.step===summary.step && t.runId===summary.runId &&
        t.attempt===summary.attempt && (!detail.cloud||detail.cloud.revision===t.candidate))
        result.evidence.push(detail);
    }
  }
  return result;
}
