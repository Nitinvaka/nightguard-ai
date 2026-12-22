import {Change} from './change';
import {Playback} from './playback';
import type {Feed} from './feed';


export function Rehearsal({data,stale}:{data:Feed;stale:boolean}){

  const scan=data.current?.scan;
  const record=data.evidence?.find(e=>e.task.pr===3 && e.task.baseline===scan?.revision);
  const finding=data.findings.find(f=>f.issue===record?.task.issue);
  if(!record||!scan||!finding)return <div className="alert">PR #3 evidence is incomplete. Check the archived run and its linked task.</div>;
  const {task,attempts,cloud,audit}=record;
  const patch=attempts.find(a=>a.candidate && a.candidate===task.candidate);
  const closed=audit.some(a=>a.kind==='closedUnmerged');
  const verified=cloud?.revision===task.candidate && cloud?.originalFixed && cloud.gate==='OK';
  const stages=[
    {name:'Scout',title:finding.rule,body:'Detected at '+scan.revision.slice(0,7)+' · '+(finding.file??'Unknown location')+(finding.line?' · Line '+finding.line:''),link:'issue'},
    {name:'Strategist',title:finding.decision==='approve'?'Approved for remediation':'Approval unconfirmed',body:'Issue '+finding.issue+' · Baseline '+task.baseline.slice(0,7),link:'issue'},
    {name:'Tirion',title:patch?'Candidate '+patch.candidate?.slice(0,7):'Candidate unavailable',body:patch?'Attempt '+patch.number+' of 2 · Based on '+task.baseline.slice(0,7):'No matching attempt recorded.',link:'review'},
    {name:'Guardian',title:patch?.checks?.compiled&&patch.checks.passed?'Local checks passed':'Local checks unconfirmed',body:patch?.checks?patch.checks.testCount+' tests · '+(patch.checks.compiled?'Compiled':'Build failed'):'No local checks recorded.',link:'review'},
    {name:'SonarQube',title:verified?'Original issue fixed':'Fix unconfirmed',body:cloud?'Gate '+(cloud.gate??'unknown')+' · '+cloud.revision.slice(0,7)+' · Open issues '+(cloud.open??'unknown'):'Cloud evidence unavailable.',link:'review'},
    {name:'PR #3',title:closed?'Closed without merging':'Closure unconfirmed',body:'Recorded task verdict · '+task.step,link:'file'}
  ];
  const events=data.events.filter(e=>!e.taskId||e.taskId===task.id);
  return <Playback key={task.id+'-'+events.length} stages={stages} events={events} stale={stale}
    comparison={seq=><Change data={data} record={record} position={seq}/>}/>;
}
