import {useState} from 'react';
import type {Feed} from './feed';
import {Icon} from './art';

type Task=NonNullable<Feed['report']>['tasks'][number];
const actions:Partial<Record<Task['step'],string>>={
  READY_FOR_REVIEW:'Review candidate',PAUSED:'Reconcile interrupted work',BLOCKED:'Check prerequisites',
  UNVERIFIED:'Verify candidate evidence',DEFERRED:'Reassess scope',REJECTED:'Review rejection',
  CLOSED_UNMERGED:'Check closure'
};
const label=(s:string)=>s.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').toLowerCase().replace(/^./,x=>x.toUpperCase());
const gate=(s?:string|null)=>({OK:'Passed',ERROR:'Failed',WARN:'Warning'}[s??'']??'Unknown');
export function duration(ms:number|null){
  if(ms===null)return 'Unknown';
  if(ms<1000)return ms+' ms';
  const seconds=Math.floor(ms/1000);
  if(seconds<60)return Number((ms/1000).toFixed(2))+' s';
  return seconds<3600?Math.floor(seconds/60)+'m '+seconds%60+'s':
    Math.floor(seconds/3600)+'h '+Math.floor(seconds%3600/60)+'m';
}
export function summarize(data:Feed){
  const tasks=data.report?.tasks??[];
  const scan=data.current?.scan;
  const rows=tasks.map(task=>{
    const finding=data.findings.find(f=>f.issue===task.issue&&task.baseline===scan?.revision);
    const detail=data.evidence?.find(e=>e.task.id===task.id&&e.task.candidate===task.candidate);
    const cloud=detail?.cloud?.revision===task.candidate?detail?.cloud:null;
    const checks=detail?.attempts.find(a=>a.candidate&&a.candidate===task.candidate)?.checks;
    return {task,finding,cloud,checks,action:actions[task.step],
      improved:!!finding&&scan?.gate==='ERROR'&&cloud?.gate==='OK'};
  });
  const unassigned=data.findings.filter(f=>!rows.some(r=>r.finding===f));
  const decisions=rows.filter(r=>r.action);
  const run=data.current?.run;
  const shiftAction=run&&actions[run.step]&&!decisions.some(r=>r.task.id===run.taskId)?actions[run.step]:undefined;
  const count=decisions.length+unassigned.length+Number(!!shiftAction);
  const agents=['Supervisor','Scout','Strategist','Tirion','Guardian','Publisher','Observer'].map(actor=>{
    const events=data.events.filter(e=>e.actor===actor);
    return {actor,events,dispatches:events.filter(e=>e.kind==='dispatch').length};
  }).filter(a=>a.events.length);
  return {rows,decisions,unassigned,shiftAction,count,agents,resolved:rows.filter(r=>r.task.step==='RESOLVED').length};
}

type Props={data:Feed;stamp:(v:string)=>string;stale:boolean};
export function Morning({data,stamp,stale}:Props){
  const [filter,choose]=useState('All');
  const {overview,current,report}=data;
  if(!current||!report)return <p>No saved shift to summarize.</p>;
  const {scan,run}=current;
  const {timing}=report;
  const {rows,decisions,unassigned,shiftAction,count,agents,resolved}=summarize(data);
  const elapsed=timing.elapsedMs;
  const end=elapsed===null?null:new Date(Date.parse(run.startedAt)+elapsed).toISOString();
  const later=end?data.events.filter(e=>e.recordedAt>end):[];
  const metrics=[
    ['clock','Shift duration',elapsed===null&&run.active?'In progress':duration(elapsed)],
    ['issue','Open at scan',scan?.unresolved??'—'],
    ['shield','Tasks resolved',rows.length?resolved+' / '+rows.length:'No tasks'],
    ['review','Needs attention',count]
  ] as const;
  const headline=stale?'Last saved report':run.active?'Shift in progress':count?'Review needed':
    !scan?'Scan unavailable':resolved?'Remediation recorded':scan.unresolved?'Findings recorded':'No open findings at scan';
  return <div className="morning">
    <section className="brief">
      <div className="flex"><span className="over">{overview.source==='rehearsal'?'PR #3 rehearsal':'Selected shift'} · {run.id.slice(0,8)}</span>
        <span className="tag push">{label(run.step)}</span></div>
      <h2>{headline}</h2>
      <p>{stamp(run.startedAt)} IST {end&&' → '+stamp(end)+' IST'}</p>
      <div className="metrics">{metrics.map(([icon,name,value])=><div className="metric" key={name}>
        <Icon name={icon}/><div><small>{name}</small><b>{value}</b></div></div>)}</div>
    </section>
    <div className="grid">
      <div className="stack">
        <article className="card"><header><h2>Quality gate</h2><a className="link" href="#issue">Scan details →</a></header>
          <div className="row"><div><strong>Original scan</strong><small>{scan?scan.revision.slice(0,7)+' · '+stamp(scan.analyzedAt)+' IST':'No scan evidence'}</small></div>
            <span className={'tag push '+(scan?.gate==='OK'?'good':'warn')}>{gate(scan?.gate)}</span></div>
          {rows.filter(r=>r.task.candidate).map(({task,cloud,improved})=>
            <div key={task.id} className="row"><div><strong>Candidate · {task.candidate?.slice(0,7)}</strong>
              <small>{improved?'Failed → Passed · ':''}{cloud?(cloud.originalFixed?'Original issue fixed':'Fix unconfirmed'):'No matching verification'}
                {cloud?.open!=null?' · '+cloud.open+' open':''}</small></div>
              <span className={'tag push '+(cloud?.gate==='OK'?'good':'')}>{gate(cloud?.gate)}</span></div>)}
          {overview.source==='rehearsal'&&<p className="reportNote">Candidate results apply to the rehearsal branch only.</p>}
        </article>
        <article className="card"><header><h2>Remediation outcomes</h2><a className="link" href="#review">Evidence →</a></header>
          {!rows.length&&<p className="reportNote">No tasks linked to this shift.</p>}
          {rows.map(({task,finding,checks})=><details key={task.id}>
            <summary>{finding?.rule??task.issue} · {label(task.step)} {task.pr&&' · PR #'+task.pr}</summary>
            <div className="reportNote">{finding?.file&&<p>{finding.file} · Line {finding.line??'unknown'}</p>}
              <p>Attempts used · {task.attempt} of 2</p>
              <p>Guardian · {checks?checks.testCount+' tests · '+(checks.compiled&&checks.passed?'Passed':'Failed'):'Checks unavailable'}</p>
              {task.runId!==run.id&&<p>Latest task state from shift {task.runId.slice(0,8)}</p>}
              <a href="#review" className="link">Inspect changes →</a></div></details>)}
        </article>
      </div>
      <div className="stack">
        <article className="card"><header><h2>Outstanding decisions</h2><span className={'tag '+(count?'warn':'')}>{count}</span></header>
          {!count&&<p className="reportNote">{scan?'No pending decisions recorded for this shift.':'No recorded decisions. Scan status is unknown.'}</p>}
          {shiftAction&&<a className="row" href="#clock">{shiftAction} →</a>}
          {decisions.map(({task,action,finding})=><a key={task.id} className="row" href={['PAUSED','BLOCKED'].includes(task.step)?'#clock':'#review'}>
            <div><strong>{action} →</strong><small>{finding?.rule??task.issue} · {label(task.step)}</small></div></a>)}
          {unassigned.map(f=><a className="row" key={f.issue} href="#issue"><div><strong>{f.rule} →</strong>
            <small>{f.decision==='approve'?'Approved without a linked task':f.decision==='defer'?'Deferred at scan':'Review unassessed finding'}</small></div></a>)}
          <p className="reportNote">Across repository · {overview.pendingReviews} awaiting review · {overview.pausedTasks} paused</p>
        </article>
        <article className="card"><header><h2>Time breakdown</h2><Icon name="clock"/></header>
          <details><summary>Execution · {duration(elapsed)}</summary>
            <div className="reportNote">{Object.entries(timing).filter(([key])=>key!=='elapsedMs').map(([key,value])=>
              <div className="detail" key={key}><span>{key==='unknownMs'?'Unclassified':label(key.slice(0,-2))}</span><b>{value===null?'Not measured':duration(value)}</b></div>)}</div>
          </details>
          <p className="reportNote">{later.length?later.length+' later events excluded from execution time. Last record · '+stamp(run.lastEventAt)+' IST':
            'Unclassified time has no measured activity breakdown.'}</p>
        </article>
      </div>
    </div>
    <article className="card activity"><header><h2>Agent activity</h2>
      <select aria-label="Filter agent activity" value={filter} onChange={e=>choose(e.target.value)}>
        <option value="All">All agents</option>{agents.map(a=><option key={a.actor} value={a.actor}>{a.actor==='Supervisor'?'Omega':a.actor}</option>)}
      </select></header>
      {!agents.length&&<p className="reportNote">No agent assignments recorded.</p>}
      {agents.filter(a=>filter==='All'||filter===a.actor).map(({actor,events,dispatches})=>
        <details key={actor} open={filter!=='All'}>
          <summary>{actor==='Supervisor'?'Omega Supervisor':actor} · {dispatches} {dispatches===1?'dispatch':'dispatches'} · {events.length} events</summary>
          {events.map(e=><div className="row" key={e.seq}><div><strong>{label(e.step??e.state)} · {label(e.kind)}</strong>
            <small>{stamp(e.recordedAt)} IST · {label(e.state)}</small></div></div>)}
        </details>)}
      <a className="link row" href="#pulse">Full timeline · {data.events.length} events including lifecycle records →</a>
    </article>
  </div>;
}
