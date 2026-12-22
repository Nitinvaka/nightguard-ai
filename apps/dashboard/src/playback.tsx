import {useEffect,useRef,useState} from 'react';
import type {Feed} from './feed';
import {Icon} from './art';

type Entry=Feed['events'][number];
type Stage={name:string;title:string;body:string;link:string};
const milestones=['scan','selected','patched','localPassed','cloudVerified','closedUnmerged'];
const cues=[
  'Show the original SonarQube finding and the flagged line below.',
  'Match the approved issue to the scanned baseline before proposing a change.',
  'Compare the two revisions. The input and radix stay the same.',
  'Check the candidate build and test result before publication.',
  'Compare the candidate gate with the original failing scan.',
  'Finish with the recorded PR outcome and open the morning report.'
];
export function guidePositions(events:Entry[]){
  const indexes=milestones.map(kind=>events.findIndex(e=>e.kind===kind));
  return indexes.every((n,i)=>n>(indexes[i-1]??-1))?indexes:null;
}
const icons=['search','plan','code','shield','pulse','branch'] as const;
const audit=['publication','cloudVerified','guardianAccepted','closedUnmerged'];
const captions:Record<string,string>={
  begin:'Shift started',ready:'Preflight passed',reconciled:'Recovery complete',
  baselinePassed:'Baseline checks passed',finish:'Local shift finished',
  publication:'Candidate published to PR #3',guardianAccepted:'Guardian accepted the fix'
};
const readable=(s:string)=>s.toLowerCase().replaceAll('_',' ');
export function eventDelay(events:Entry[],index:number,speed:number){
  const start=Date.parse(events[index]!.recordedAt);
  const end=Date.parse(events[index+1]!.recordedAt);
  return Math.max(1300,Math.min(3500,end-start))/speed;
}
export function Playback({events,stages,stale,comparison}:{comparison?:(seq:number)=>React.ReactNode;events:Entry[];stages:Stage[];stale:boolean}){
  const panel=useRef<HTMLElement>(null);
  const finish=useRef<HTMLAnchorElement>(null);
  const [guided,guide]=useState(false);
  const [index,setIndex]=useState(0);
  const [playing,play]=useState(false);
  const [speed,setSpeed]=useState(1);
  const last=events.length-1;
  const event=events[index];
  useEffect(()=>{
    function hide(){if(document.hidden)play(false);}
    document.addEventListener('visibilitychange',hide);
    return ()=>document.removeEventListener('visibilitychange',hide);
  },[]);
  useEffect(()=>{
    if(!playing)return;
    if(stale||index>=last){play(false);return;}
    const timer=window.setTimeout(()=>setIndex(index+1),eventDelay(events,index,speed));
    return ()=>clearTimeout(timer);
  },[playing,stale,index,last,speed,events]);
  useEffect(()=>{
    if(guided)panel.current?.scrollIntoView({block:'start'});
  },[guided]);
  if(!event)return <p className="body">No recorded events available.</p>;
  const seek=(i:number)=>{play(false);setIndex(i);};
  const milestone=milestones.indexOf(event.kind);
  const stage=stages[milestone];
  const logged=audit.includes(event.kind);
  const outgoing=event.kind==='dispatch';
  const active=logged?({publication:5,cloudVerified:4,guardianAccepted:3,closedUnmerged:5} as Record<string,number>)[event.kind]!
    :stages.findIndex(s=>s.name===event.actor);
  const heading=stage?.title??(outgoing?(event.actor==='Supervisor'?'Omega':event.actor)+' · '+readable(event.step??event.state)
    :captions[event.kind]??event.kind);
  const note=stage?.body??(event.kind==='finish'?'Publication and cloud verification are recorded separately.':
    (event.prior?readable(event.prior)+' → ':'')+readable(event.state));
  const positions=milestones.map(kind=>events.findIndex(e=>e.kind===kind));
  const tour=guidePositions(events);
  const demo=guided&&!!tour&&milestone>=0;
  const next=positions.find(i=>i>index);
  const time=new Date(event.recordedAt).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',hour12:false});
  return <section className="card replay" ref={panel}>
    <header><h2>PR #3 · Execution replay</h2>
      {tour&&<button className="ghost" aria-pressed={demo} onClick={()=>{
        if(!demo)seek(tour[0]!);
        guide(!demo);
      }}>{demo?'Exit guide':'Guided demo'}<Icon name={demo?'close':'arrow'}/></button>}</header>
    <div className="network">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {stages.map((s,i)=>{
          const x=i<3?16:84,y=18+(i%3)*32;
          const path='M50 50 L'+x+' '+y;
          return <g key={s.name}><path d={path} vectorEffect="non-scaling-stroke"/>
            {i===active&&<path key={event.seq} d={path} pathLength="1" vectorEffect="non-scaling-stroke"
              className={logged?'auditLine':'packet '+(outgoing?'send':'receive')}/>}</g>;
        })}
      </svg>
      <button className={'hub '+(active<0?'lit':'')} onClick={()=>{guide(false);seek(0);}} aria-label="Omega Supervisor, restart replay">
        <Icon name="moon"/>Omega<small>Supervisor</small></button>
      {stages.map((s,i)=><button key={s.name} disabled={positions[i]===-1} aria-pressed={i===active}
        className={'station '+(positions[i]!>=0&&positions[i]!<=index?'visited':'')}
        style={{gridColumn:i<3?1:3,gridRow:i%3+1}} onClick={()=>seek(positions[i]!)}>
        <Icon name={icons[i]!}/>{s.name}</button>)}
    </div>
    {!demo&&<div className="transport">
      <button className="primary" disabled={stale} onClick={()=>{if(index===last)setIndex(0);play(!playing);}}>
        {playing?'Pause':index===last?'Replay':'Play'}</button>
      <button className="ghost" aria-label="Previous event" disabled={!index} onClick={()=>seek(index-1)}>‹</button>
      <input aria-label="Recorded event" type="range" min={1} max={events.length} value={index+1} aria-valuetext={(index+1)+" of "+events.length+" · "+heading}
        onChange={e=>seek(Number(e.target.value)-1)}/>
      <button className="ghost" aria-label="Next event" disabled={index===last} onClick={()=>seek(index+1)}>›</button>
      <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
        {[0.5,1,2].map(n=><option key={n} value={n}>{n}×</option>)}</select>
    </div>}
    <div className="body" aria-live={playing?'off':'polite'}>
      <div className="replayMeta"><span>{index+1} / {events.length} · {logged?'Audit record':active<0?'Omega Supervisor':outgoing?'Dispatch':'Result'}</span>
      <time dateTime={event.recordedAt}>{time} IST</time></div>
      <h3>{heading}</h3><p>{note}</p>
      {demo&&<div className="cue">
        <strong>{milestone+1} of {milestones.length} · {stage?.name}</strong>
        <p>{cues[milestone]}</p>
        <div className="flex"><button className="ghost" disabled={!milestone} onClick={()=>seek(tour[milestone-1]!)}>Back</button>
          {next===undefined?<a ref={finish} className="primary flex push" href="#file">Morning report <Icon name="arrow"/></a>:
          <button className="primary push" onClick={()=>{seek(next);if(next===positions.at(-1))requestAnimationFrame(()=>finish.current?.focus());}}>Next · {stages[milestone+1]?.name}<Icon name="arrow"/></button>}
        </div></div>}
      {!demo&&<><div className="flex"><a className="link" href={'#'+(stage?.link??(logged?'review':'pulse'))}>View evidence →</a>
        <button className="ghost push" onClick={()=>seek(next??0)}>{next===undefined?'Start over':'Next step'}<Icon name="arrow"/></button></div>
      <small>Recorded times · Pauses compressed · Select an agent to jump to its result.</small></>}
    </div>
    {comparison?.(event.seq)}
  </section>;
}
