import {useState} from 'react';
import type {DashboardResponse} from '@nightguard/contracts';
import type {Feed} from './feed';
import source from './pr3.json';

type Detail=DashboardResponse<'task'>;
type Mode='Unified'|'Split'|'Original'|'Corrected';
type Props={data:Feed;record:Detail;position?:number};
export function matchesChange(data:Feed,record:Detail){
  const {task}=record;
  return data.overview.source==='rehearsal' && record.source==='rehearsal' &&
    record.branch==='rehearsal/quantity-import' && data.current?.scan?.revision===source.baseline &&
    data.current.run.id===task.runId && task.pr===3 && task.issue===source.issue &&
    task.baseline===source.baseline && task.candidate===source.candidate &&
    data.findings.some(f=>f.issue===source.issue && f.rule===source.rule &&
      f.file===source.file && f.line===source.line) &&
    record.attempts.some(a=>a.runId===task.runId && a.candidate===source.candidate);
}

function Code({side,context}:{side:'before'|'after'|'both';context:boolean}){
  const row=(i:number,added:boolean)=>{
    const line=i+1,changed=line===source.line;
    const code=(added?source.after:source.before)[i]!;
    const token=added?'Number.parseInt':'parseInt';
    const [start,end]=code.split(token);
    return <div className={'codeRow '+(changed?(added?'insert':'remove'):'')} key={line+'-'+added}>
      <span>{line}</span><b>{changed?(added?'+':'−'):' '}</b>
      <code>{changed?<>{start}<mark>{token}</mark>{end}</>:code}</code>
    </div>;
  };
  return <div className="listing">
    {side!=='both'&&<strong>{side==='before'?'Scout · Original':'Tirion · Corrected'}</strong>}
    {source.before.map((_,i)=>{
      const changed=i+1===source.line;
      if(!changed&&!context)return null;
      return changed&&side==='both'?[row(i,false),row(i,true)]:row(i,side==='after');
    })}
  </div>;
}

export function Change({data,record,position}:Props){
  const [mode,setMode]=useState<Mode>('Unified');
  const [context,expand]=useState(false);
  if(!matchesChange(data,record))return position===undefined?<p>No matching source diff available.</p>:null;
  const reached=(kind:string)=>position===undefined||data.events.some(e=>e.kind===kind&&e.seq<=position&&
    (!e.taskId||e.taskId===record.task.id));
  if(!reached('scan'))return null;
  const patched=reached('patched');
  const view=patched?mode:'Original';
  const checks=record.attempts.find(a=>a.candidate===source.candidate&&a.runId===record.task.runId)?.checks;
  const cloud=record.cloud;
  const modes:Mode[]=['Unified','Split','Original','Corrected'];
  return <section className="change" aria-label="PR #3 code comparison">
    <div className="changeHead"><strong>order-import.ts</strong>
      <small>Line {source.line} · {source.rule}</small>
      {patched&&<b className="push"><span className="plus">+1</span> <span className="minus">−1</span></b>}</div>
    <div className="changeTools">
      {patched&&<div role="group" aria-label="Diff layout">{modes.map(m=>
        <button key={m} aria-pressed={m===view} onClick={()=>setMode(m)}>{m}</button>)}</div>}
      <button className="link" aria-expanded={context} onClick={()=>expand(!context)}>{context?'Changes only':'Show function'}</button>
    </div>
    <div className={view==='Split'?'splitCode':''}>
      {view==='Split'?<><Code side="before" context={context}/><Code side="after" context={context}/></>:
        <Code side={view==='Unified'?'both':view==='Original'?'before':'after'} context={context}/>}
    </div>
    <div className="changeNotes">
      <div><b>Scout · {source.baseline.slice(0,7)}</b> Flagged the global parseInt call.</div>
      {patched&&<div><b>Tirion · {source.candidate.slice(0,7)}</b> Used Number.parseInt with the same input and radix 10.</div>}
      {reached('localPassed')&&<div><b>Guardian</b> {checks?
        (checks.compiled?'Compiled':'Build failed')+' · '+checks.testCount+' tests · '+(checks.passed?'Passed':'Failed'):'Checks unavailable'}</div>}
      {reached('cloudVerified')&&cloud?.revision===source.candidate&&<div><b>SonarQube</b> Gate {cloud.gate??'unknown'} · {cloud.originalFixed?'Original issue fixed':'Fix unconfirmed'}</div>}
    </div>
  </section>;
}
