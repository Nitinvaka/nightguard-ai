import {Change} from './change';
import type {DashboardResponse} from '@nightguard/contracts';
import type {Feed} from './feed';
import {Icon} from './art';

type Detail=DashboardResponse<'task'>;
type Task=Detail['task'];
type Props={data:Feed;stamp:(s:string)=>string;stale:boolean};
const readable=(s:string)=>s.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').toLowerCase().replace(/^./,x=>x.toUpperCase());
const checks=(c:Detail['baselineChecks'])=>c?
  (c.compiled?'Compiled':'Build failed')+' · '+c.testCount+' tests · '+(c.passed?'Passed':'Failed'):'Not recorded';
function Line({name,value}:{name:string;value:string|number|null}){
  return <div className="detail"><span>{name}</span><b>{value??'Not recorded'}</b></div>;
}
function Revisions({task}:{task:{baseline:string|null;candidate:string|null}}){
  return <div className="revisions"><Line name="Baseline" value={task.baseline}/>
    <Line name="Candidate" value={task.candidate}/></div>;
}
export function Evidence({data,stamp}:Props){
  const tasks=data.report?.tasks??[];
  if(!tasks.length)return <article className="card body"><span className="tag preview">Selected shift</span>
    <h2>No remediation tasks</h2><p>{data.current?.scan?.unresolved===0?'Scout found no open issues at this revision.':'No task is linked to this shift.'} Candidate details appear on shifts with linked tasks.</p>
    <a className="link" href="#issue">View scan evidence →</a></article>;
  return <div className="stack">{tasks.map(task=>{
    const detail=data.evidence?.find(d=>d.task.id===task.id);
    const finding=data.findings.find(f=>f.issue===task.issue && data.current?.scan?.revision===task.baseline);
    const cloud=detail?.cloud;
    return <article className="card" key={task.id}>
      <header><h2>{finding?.rule??task.issue}</h2><span className={'tag '+(task.step==='RESOLVED'?'good':'preview')}>{readable(task.step)}</span></header>
      <div className="body">
        {finding&&<p>{finding.file} · Line {finding.line??'unknown'} · {task.issue}</p>}
        <Revisions task={task}/>
        {task.pr&&<a className="link" target="_blank" rel="noreferrer" href={'https://github.com/'+data.overview.repository+'/pull/'+task.pr}>View PR #{task.pr} on GitHub ↗</a>}
        {!detail?<p role="status">Task details unavailable. The shift summary is still available.</p>:<>
          <Change data={data} record={detail}/>
          <div className="grid proof"><section><h3>Guardian validation</h3>
            <Line name="Baseline" value={checks(detail.baselineChecks)}/>
            {detail.attempts.map(a=><div key={a.number}>
              <Line name={'Attempt '+a.number+' of 2'} value={readable(a.outcome)}/>
              <Line name="Revision" value={a.candidate}/>
              <Line name="Local checks" value={checks(a.checks)}/>
            </div>)}
            {!detail.attempts.length&&<p>No attempts recorded.</p>}
          </section><section><h3>Candidate analysis</h3>
            {cloud?<><Line name="Gate" value={cloud.gate}/>
              <Line name="Original issue" value={cloud.originalFixed?'Fixed':'Fix unconfirmed'}/>
              <Line name="Open issues" value={cloud.open}/><Line name="New issues" value={cloud.newIssues}/>
              <Line name="Analyzed revision" value={cloud.revision}/></>:<p>No matching cloud verification.</p>}
          </section></div>
          {!!detail.audit.length&&<><h3>Audit trail · IST</h3>{detail.audit.map(a=>
            <Line key={a.kind} name={readable(a.kind)} value={stamp(a.recordedAt)}/>)}</>}

        </>}
        <a className="link" href="#clock">Check recovery status →</a>
      </div>
    </article>;
  })}</div>;
}

const guidance:Partial<Record<Task['step'],string>>={
  WAIT:'Wait for the scheduled check. Verify worker availability before intervening.',
  PAUSED:'Reconcile the interrupted operation with Git and GitHub before retrying. Check whether the candidate or PR already exists.',
  BLOCKED:'Inspect the last handoff and restore the missing prerequisite before restarting.',
  UNVERIFIED:'Verify the exact candidate revision and original issue in SonarQube before accepting the change.',
  READY_FOR_REVIEW:'Review the candidate and its checks in GitHub.',
  RECOVER:'Omega is reconciling saved work. Check the latest handoff before starting another worker.',
  RETRY:'Check the failed attempt and remaining budget before another patch.'
};
export function Recovery({data,stamp,stale}:Props){
  const r=data.current?.run;
  if(!r)return <p>No saved checkpoint.</p>;
  const tasks=data.report?.tasks.filter(t=>guidance[t.step])??[];
  const checkpoints=tasks.length?tasks:[r];
  return <div className="grid"><div className="stack">{checkpoints.map(t=>
    <article className="card" key={t.id}><header><h2>{'issue' in t?t.issue:'Shift checkpoint'}</h2>
      <span className={'tag '+(guidance[t.step]?'warn':'preview')}>{readable(t.step)}</span></header>
      <div className="body"><h3>{stale?'Reconnect before acting':guidance[t.step]?'Next check':r.active?'Shift in progress':'No recovery requested'}</h3>
        <p>{stale?'This checkpoint may have changed.':guidance[t.step]??(r.active?'Monitor the current assignment and confirm worker availability.':'No interrupted work is flagged in this shift.')}</p>
        <Line name="Resume step" value={t.resume?readable(t.resume):null}/>
        {t.step==='WAIT'&&<Line name="Scheduled check" value={t.wakeAt?stamp(t.wakeAt)+' IST':null}/>}
        <Line name="Attempts used" value={t.attempt+' of 2'}/>
        {t.attempt===2&&<p>Attempt budget exhausted. No further patch attempts remain.</p>}
        <Revisions task={t}/>
        <a className="link" href="#review">Inspect remediation evidence →</a>
      </div></article>)}</div>
    <article className="card"><header><h2>Supervisor record</h2><Icon name="clock"/></header>
      <div className="body"><Line name="Shift" value={r.id.slice(0,8)}/>
        <Line name="Last event" value={stamp(r.lastEventAt)+' IST'}/>
        <Line name="Heartbeat" value={r.heartbeatAt?stamp(r.heartbeatAt)+' IST':'Unknown'}/>
        <Line name="Assignment" value={r.assignment?r.assignment.actor+' · '+r.assignment.status:'None'}/>
        <Line name="Paused across repository" value={data.overview.pausedTasks}/>
        <p>Read only. Opening this page never resumes a task.</p>
        <a className="link" href="#pulse">View timeline →</a>
      </div></article></div>;
}
