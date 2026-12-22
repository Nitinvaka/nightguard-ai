import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { dashboardSchemas, type DashboardView, type DashboardResponse } from '@nightguard/contracts';

export type DashboardConfig={path:string;source?:'live'|'rehearsal'};
export type DashboardQuery={id?:string;after?:number;limit?:number};
type Row=Record<string,SQLOutputValue>;
const repository='Nitinvaka/nightguard-ai';
const iso=(ms:unknown)=>new Date(Number(ms)).toISOString();
const optionalTime=(ms:unknown)=>ms==null?null:iso(ms);
const publicId=(value:string)=>createHash('sha256').update(value).digest('hex');
const json=(value:unknown)=>JSON.parse(String(value));
const projectFile=(value:unknown)=>typeof value==='string' && /^[\w.-]+(?:\/[\w.-]+)*$/.test(value)
  && !value.split('/').includes('..') ? value:null;

function scanData(db:DatabaseSync,repo:string,id?:string){
  const row=db.prepare(`SELECT a.run,e.result FROM assignments a JOIN runs r ON r.id=a.run
    JOIN evidence e ON e.assignment=a.id WHERE r.repo=? AND (? IS NULL OR r.id=?)
    AND json_extract(a.ticket,'$.step')='SCAN' AND json_extract(e.result,'$.type')='scan'
    ORDER BY e.recorded DESC,e.rowid DESC LIMIT 1`).get(repo,id??null,id??null);
  if(!row)return null;
  const {revision,evidence,findings}=json(row.result);
  if(!evidence || !Array.isArray(evidence.issues) || evidence.issues.length!==findings ||
      evidence.issues.some((issue:{baseline:string})=>issue.baseline!==revision))
    throw Error('Incomplete scan');
  const metrics=Object.fromEntries(['ncloc','bugs','code_smells','vulnerabilities','security_hotspots',
    'coverage','duplicated_lines_density'].map(k=>{
      const value=evidence.metrics?.[k];
      return [k,typeof value==='string' && /^\d+(?:\.\d+)?$/.test(value)?Number(value):null];
    }));
  return {summary:{runId:row.run,revision,analyzedAt:new Date(evidence.date).toISOString(),
    gate:evidence.gate,unresolved:findings,metrics},evidence};
}

function runData(db:DatabaseSync,row:Row){
  const s=json(row.snapshot);
  const bounds=db.prepare(`SELECT min(recorded) started,max(seq) seq,max(recorded) last
    FROM events WHERE run=?`).get(String(row.id))!;
  const job=db.prepare("SELECT status,ticket FROM assignments WHERE run=? AND status IN ('pending','sent')").get(String(row.id));
  const ticket=job && json(job.ticket);
  return {id:row.id,step:s.step,active:row.active===1,version:row.version,lastSeq:bounds.seq,
    startedAt:iso(bounds.started),lastEventAt:iso(bounds.last),deadline:iso(s.deadline),drainAt:iso(s.drainAt),
    attempt:s.attempt,calls:s.calls,modelLimit:s.modelLimit,heartbeatAt:null,
    taskId:s.issue?publicId(JSON.stringify([row.repo,s.baseline,s.issue])):null,
    candidate:s.candidate??null,baseline:s.baseline??null,resume:s.resume??null,wakeAt:optionalTime(s.wakeAt),
    assignment:job?{actor:ticket.actor,step:ticket.step,status:job.status}:null};
}

function taskSummary(row:Row){
  const s=json(row.snapshot);
  return {id:publicId(String(row.id)),runId:s.run,step:s.step,issue:row.issue,baseline:row.baseline,
    candidate:s.candidate??null,attempt:s.attempt,pr:s.pr??null,resume:s.resume??null,wakeAt:optionalTime(s.wakeAt)};
}

function checks(result:unknown){
  const data=result && json(result).checks;
  return data?{compiled:data.compiled,passed:data.passed,testCount:data.names.length}:null;
}

function taskData(db:DatabaseSync,row:Row){
  const task=taskSummary(row);
  const results=db.prepare(`SELECT e.result,a.run,json_extract(a.ticket,'$.step') step,
    json_extract(a.ticket,'$.candidate') candidate FROM assignments a JOIN evidence e ON a.id=e.assignment
    WHERE a.task=? ORDER BY e.recorded DESC,e.rowid DESC`).all(String(row.id));
  const attempts=db.prepare('SELECT * FROM attempts WHERE task=? ORDER BY number').all(String(row.id)).map(a=>({
    number:a.number,runId:a.run,candidate:a.candidate,outcome:a.outcome,
    checks:checks(results.find(e=>e.step==='LOCAL_CHECK' && e.candidate===a.candidate && e.run===a.run)?.result)
  }));
  const hasAudit=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='rehearsal_audit'").get();
  const entries=hasAudit && row.repo==='rehearsal/pr-3' ?
    db.prepare('SELECT * FROM rehearsal_audit WHERE task=? ORDER BY rowid').all(String(row.id)):[];
  const audit=entries.map(e=>({kind:e.kind,recordedAt:iso(e.recorded)}));
  const observation=entries.find(e=>e.kind==='cloudVerified');
  const result=results.find(e=>e.step==='CLOUD_CHECK' && e.candidate===task.candidate);
  const proof=observation?json(observation.evidence).proof:null;
  const scan=result?json(result.result):null;
  let cloud=null;
  if(proof && proof.issue===task.issue && proof.revision===task.candidate){
    cloud={revision:proof.revision,gate:proof.gate,open:proof.open,newIssues:null,
      originalFixed:proof.status==='CLOSED' && proof.resolution==='FIXED'};
  }else if(scan?.type==='analysis' && scan.revision===task.candidate){
    cloud={revision:scan.revision,gate:scan.gate,open:null,newIssues:scan.newIssues,originalFixed:scan.originalFixed};
  }
  return {task,attempts,baselineChecks:checks(results.find(r=>r.step==='BASELINE')?.result),audit,cloud,diff:null};
}

function findings(db:DatabaseSync,repo:string,id:string,after:number,limit:number){
  const data=scanData(db,repo,id);
  const row=db.prepare(`SELECT e.result,a.ticket FROM evidence e JOIN assignments a ON a.id=e.assignment
    WHERE a.run=? AND json_extract(a.ticket,'$.step')='SELECT' ORDER BY a.version DESC LIMIT 1`).get(id);
  const selection=row && json(row.result);
  const decisions=new Map<string,string>();
  if(data && selection?.type==='evaluated' && selection.revision===data.summary.revision &&
    selection.analysisId===data.evidence.analysisId){
    for(const d of selection.decisions) decisions.set(d.issue,d.decision);
  }
  const issues:Record<string,unknown>[]=data?.evidence.issues??[];
  if(data && row && selection?.type==='selected' && json(row.ticket).baseline===data.summary.revision &&
    issues.some(f=>f.issueKey===selection.issue))decisions.set(selection.issue,'approve');
  const page=issues.slice(after,after+limit).map(f=>({issue:f.issueKey,rule:f.rule,file:projectFile(f.file),
    line:f.line??null,decision:decisions.get(String(f.issueKey))??null}));
  return {runId:id,scan:data?.summary??null,findings:page,nextCursor:after+page.length,hasMore:after+page.length<issues.length};
}

function page(rows:Row[],after:number,limit:number){
  const items=rows.slice(0,limit);
  return {items,nextCursor:Number(items.at(-1)?.cursor??after),hasMore:rows.length>limit};
}

function query(db:DatabaseSync,repo:string,view:DashboardView,{id='',after=0,limit=50}:DashboardQuery){
  if(view==='overview'){
    const latest=db.prepare('SELECT id FROM runs WHERE repo=? ORDER BY rowid DESC LIMIT 1').get(repo);
    const active=db.prepare('SELECT id FROM runs WHERE repo=? AND active=1').get(repo);
    const counts=db.prepare(`SELECT count(*) FILTER(WHERE json_extract(snapshot,'$.step')='READY_FOR_REVIEW') reviews,
      count(*) FILTER(WHERE json_extract(snapshot,'$.step')='PAUSED') paused FROM tasks WHERE repo=?`).get(repo)!;
    return {activeRunId:active?.id??null,latestRunId:latest?.id??null,scan:scanData(db,repo)?.summary??null,
      pendingReviews:counts.reviews,pausedTasks:counts.paused};
  }
  if(view==='runs'){
    const rows=db.prepare('SELECT rowid AS cursor,* FROM runs WHERE repo=? AND rowid>? ORDER BY rowid LIMIT ?')
      .all(repo,after,limit+1);
    const {items,...cursor}=page(rows,after,limit);
    return {...cursor,runs:items.map(row=>runData(db,row))};
  }
  if(view==='task'){
    const row=db.prepare('SELECT * FROM tasks WHERE repo=? AND public_id(id)=?').get(repo,id);
    return row?taskData(db,row):null;
  }
  const row=db.prepare('SELECT * FROM runs WHERE repo=? AND id=?').get(repo,id);
  if(!row)return null;
  if(view==='findings')return findings(db,repo,id,after,limit);
  if(view==='events'){
    const rows=db.prepare(`SELECT e.seq AS cursor,e.*,a.ticket FROM events e LEFT JOIN assignments a
      ON a.id=e.assignment AND a.run=e.run WHERE e.run=? AND e.seq>? ORDER BY e.seq LIMIT ?`).all(id,after,limit+1);
    const {items,...cursor}=page(rows,after,limit);
    return {runId:id,...cursor,events:items.map(e=>{
      const ticket=e.ticket && json(e.ticket);
      return {seq:e.seq,recordedAt:iso(e.recorded),kind:e.kind,prior:e.prior,state:e.state,
        actor:ticket?.actor??null,step:ticket?.step??null,taskId:e.task?publicId(String(e.task)):null};
    })};
  }
  const run=runData(db,row);
  if(view==='run')return {run,scan:scanData(db,repo,id)?.summary??null};
  const rows=db.prepare(`SELECT rt.rowid AS cursor,t.* FROM run_tasks rt JOIN tasks t ON rt.task=t.id
    WHERE rt.run=? AND t.repo=? AND rt.rowid>? ORDER BY rt.rowid LIMIT ?`).all(id,repo,after,limit+1);
  const {items,...cursor}=page(rows,after,limit);
  // Audit entries may arrive long after the shift ends.
  const end=db.prepare('SELECT recorded FROM events WHERE run=? AND state IN (\'FINISHED\',\'BLOCKED\') ORDER BY seq LIMIT 1').get(id);
  const elapsedMs=end?Number(end.recorded)-Date.parse(run.startedAt):null;
  return {run,...cursor,tasks:items.map(taskSummary),
    timing:{elapsedMs,activeMs:null,waitingMs:null,blockedMs:null,offlineMs:null,unknownMs:elapsedMs}};
}

export function readDashboard<K extends DashboardView>(config:DashboardConfig,view:K,params:DashboardQuery={}):DashboardResponse<K>|null {
  const {after=0,limit=50}=params;
  if(!Number.isSafeInteger(after)||after<0||!Number.isInteger(limit)||limit<1||limit>100)throw Error('Invalid page');
  const source=config.source??'live';
  const db=new DatabaseSync(config.path,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=500; BEGIN');
    if(db.prepare('PRAGMA application_id').get()?.application_id!==0x4e475350 ||
       db.prepare('PRAGMA user_version').get()?.user_version!==1)throw Error('Unsupported Supervisor database');
    db.function('public_id',{deterministic:true,directOnly:true},value=>publicId(String(value)));
    const data=query(db,source==='live'?repository:'rehearsal/pr-3',view,params);
    if(!data)return null;
    return dashboardSchemas[view].parse({...data,source,repository,
      branch:source==='live'?'main':'rehearsal/quantity-import',snapshotAt:new Date().toISOString()}) as DashboardResponse<K>;
  }finally{db.close();}
}
