import {Morning} from './morning';
import {Rehearsal} from './rehearsal';
import {Evidence,Recovery} from './review';
import {type Feed} from './feed';
import {Icon} from './art';
import night from './night.svg';

export const tabs={overview:'Overview',pulse:'Live shift',issue:'Findings',review:'Remediation evidence',clock:'Recovery',file:'Morning report'};
export type Tab=keyof typeof tabs;
export const stamp=(value:string)=>new Date(value).toLocaleString('en-GB',{
  timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'
});
const label=(v:string)=>v.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase());
const gateName=(v?:string|null)=>({OK:'Passed',ERROR:'Failed',WARN:'Warning'}[v??'']??'Unknown');
const agents=[
  ['search','Scout','Reads SonarQube findings','#7abbff'],
  ['plan','Strategist','Evaluates remediation scope','#b7a0ff'],
  ['code','Tirion','Prepares candidate changes','#ffcd7c'],
  ['shield','Guardian','Validates each candidate','#60e5bb']
] as const;

function Activity({data,short=false}:{data:Feed;short?:boolean}){
  const rows=data.events.slice(short?-4:0).reverse();
  return <article className="card"><header><h2>{short?'Recent activity':'Activity timeline'}</h2>
    {short?<a className="link flex" href="#pulse">View shift <Icon name="arrow"/></a>:<small>Newest first · IST</small>}</header>
    {!rows.length&&<p className="body">No recorded events.</p>}
    {rows.map(e=><div key={e.seq} className="row">
      <span className="symbol"><Icon name={agents.find(a=>a[1]===e.actor)?.[0]??'pulse'}/></span>
      <div><strong>{e.actor??'Omega'} · {label(e.step??e.state)}</strong>
      <small>{label(e.kind.replace(/([a-z])([A-Z])/g,"$1 $2"))} · {e.prior?label(e.prior)+' → ':''}{label(e.state)}</small></div>
      <time className="push" dateTime={e.recordedAt} title={stamp(e.recordedAt)+' IST'}>{stamp(e.recordedAt).slice(-8)}</time>
    </div>)}</article>;
}

function Team({data,stale}:{data:Feed;stale:boolean}){
  const run=data.current?.run;
  return <article className="card"><header><h2>Agent team</h2><small>Omega Supervisor</small></header>
    {agents.map(([icon,name,role,color])=>{
      const job=run?.assignment;
      const status=stale?'Stale':job?.actor===name?(job.status==='sent'?'Dispatched':'Pending'):
        data.events.some(e=>e.actor===name)?'Recorded':'Idle';
      return <div className="row agent" key={name}>
        <span className="symbol" style={{color,background:color+'18'}}><Icon name={icon}/></span>
        <div><strong>{name}</strong><small>{role}</small></div>
        <span className={status==='Dispatched'?'push tag running':'push tag'}>{status==='Dispatched'&&<i className="dot"/>}{status}</span></div>;
    })}
    <div className="row"><Icon name="pulse"/><span>Supervisor</span>
    <b className="push">{run?label(run.step):'No runs'}</b></div>
  </article>;
}

export function Views({data,tab,stale,selected}:{data:Feed;tab:Tab;stale:boolean;selected:string}){
  const {overview:o,current}=data;
  const run=current?.run;
  const scan=selected?current?.scan:o.scan;
  const mismatch=scan && scan.runId!==run?.id;
  const archive=o.source==='rehearsal';
  const title=stale?'Last known status':!selected&&o.pausedTasks?'Recovery needed':
    !selected&&o.pendingReviews?'Review pending':!scan?'Awaiting scan evidence':
    archive?'Original scan · '+gateName(scan.gate):mismatch?'Earlier scan available':scan.gate==='OK'?'Saved scan passed':
    scan.gate==='ERROR'?'Saved scan failed':'Quality gate unavailable';
  const metrics=[
    ['issue',archive?'Open at scan':'Open findings',scan?.unresolved,'issue','#ffcd7c'],
    ['shield',archive?'Initial gate':'Quality gate',gateName(scan?.gate),'issue',scan?.gate==='OK'?'#60e5bb':'#ffcd7c'],
    ['review','Pending reviews',o.pendingReviews,'review','#baa4ff'],
    ['clock','Paused tasks',o.pausedTasks,'clock','#81bdff']
  ] as const;
  if(tab==='review')return <Evidence {...{data,stamp,stale}}/>;
  if(tab==='clock')return <Recovery {...{data,stamp,stale}}/>;
  if(tab==='overview')return <>
    {archive&&<Rehearsal data={data} stale={stale}/>}
    <section className="hero"><img className="scene" src={night} alt=""/>
      <span className="tag preview"><Icon name="moon"/>{selected?'Selected shift':'SonarQube Cloud'}</span>
      <h2>{title}</h2>
      <p>{scan?<>{mismatch?'Previous scan':'Analyzed'} · {stamp(scan.analyzedAt)} IST · <code>{scan.revision.slice(0,7)}</code></>:'No saved analysis for this shift.'}</p>
      <a className="primary flex" href={mismatch?'#file':'#issue'}>{mismatch?'View shift report':'Inspect findings'} <Icon name="arrow"/></a>
    </section>
    <div className="metrics">{metrics.map(([icon,name,value,target,color])=>
      <a className="metric" href={'#'+target} key={name}>
        <span className="symbol" style={{color,background:color+'18'}}><Icon name={icon}/></span>
        <div><small>{name}</small><b>{value??'—'}</b></div></a>)}</div>
    <div className="grid"><Activity data={data} short/><Team data={data} stale={stale}/></div>
    <p className="note">Reviews and paused tasks cover the repository. Activity times are in IST.</p>
  </>;
  return <Details {...{data,tab,stale}}/>;
}

function Facts({values}:{values:Record<string,string|number|null|undefined>}){
  return <div className="body">{Object.entries(values).map(([k,v])=>
    <div className="detail" key={k}><span>{k}</span><b>{v??'Not reported'}</b></div>)}</div>;
}
function Details({data,tab,stale}:{data:Feed;tab:Tab;stale:boolean}){
  const {current,report}=data;
  if(!current||!report)return <p>No Supervisor runs recorded.</p>;
  const {run,scan}=current;
  if(tab==='pulse')return <div className="grid"><Activity data={data}/>
    <div className="stack"><article className="card"><header><h2>Omega Supervisor</h2>
      <span className="tag preview">{label(run.step)}</span></header>
      <Facts values={{Shift:run.active?'Open':'Ended',Assignment:run.assignment?.actor??'None',
        Attempt:run.attempt+' / 2','Model calls':run.calls+' / '+run.modelLimit,
        Deadline:stamp(run.deadline)+' IST',Heartbeat:run.heartbeatAt?stamp(run.heartbeatAt):null,
        'Resume step':run.resume,'Wake time':run.wakeAt?stamp(run.wakeAt):null,Candidate:run.candidate}}/>
    </article><Team data={data} stale={stale}/></div></div>;
  if(tab==='issue')return !scan?<p>No scan evidence available for this run.</p>:
    <div className="grid"><article className="card"><header><h2>Open at scan</h2>{!!report.tasks.length&&<a className="link" href="#review">Evidence →</a>}<span className="tag">{scan.unresolved}</span></header>
      {!data.findings.length&&<p className="body">No open findings at {scan.revision.slice(0,7)}.</p>}
      {data.findings.map(f=><div key={f.issue} className="row"><Icon name="issue"/>
        <div><strong>{f.rule}</strong><small>{f.file??'Location unavailable'} {f.line?'· Line '+f.line:''}</small></div>
        <span className="push tag">{f.decision??'Unassessed'}</span></div>)}</article>
      <article className="card"><header><h2>SonarQube Cloud</h2></header><Facts values={{
        Gate:gateName(scan.gate),Revision:scan.revision,Analyzed:stamp(scan.analyzedAt)+' IST',
        'Lines of code':scan.metrics.ncloc,Bugs:scan.metrics.bugs,'Code smells':scan.metrics.code_smells,
        Vulnerabilities:scan.metrics.vulnerabilities,'Security hotspots':scan.metrics.security_hotspots,
        Coverage:scan.metrics.coverage===null?null:scan.metrics.coverage+'%',
        Duplication:scan.metrics.duplicated_lines_density===null?null:scan.metrics.duplicated_lines_density+'%'
      }}/></article></div>;
  return <Morning key={run.id} data={data} stamp={stamp} stale={stale}/>;
}
