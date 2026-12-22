import { githubPublisher, monitorDraft, type GitHubPort } from './publisher.js';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openSupervisor } from './checkpoints.js';
import { supervisorEngine, type Adapters } from './engine.js';
import type { Result, Ticket } from './supervisor.js';

export const scenarios = ['success','clean','retry','exhausted','scope','delayed','unverified',
  'crash-patch','crash-publish','unknown'] as const;
export type Scenario = typeof scenarios[number];
export class SimulatedInterruption extends Error {}

const run = 'simulation-1';
const baseline = 'a'.repeat(40);
const repo = 'offline/fixture';
const issue = 'SIM-S7773';
const config = {run,repository:repo,deadline:3600000,drainAt:3300000,modelLimit:2,publish:true};

// Each scenario owns an isolated directory. Receipt files represent an external system
// that can commit an effect before the supervisor receives its callback.
export function simulation(dir:string,scenario:Scenario,mode:'start'|'restart'='start') {
  const db = openSupervisor(join(dir,'supervisor.sqlite'));
  let time = 1;
  const manifest = join(dir,'scenario.txt');
  try {
    if (mode === 'start') {
      writeFileSync(manifest,scenario,{flag:'wx'});
      db.begin(config,time);
    } else {
      if (readFileSync(manifest,'utf8') !== scenario) throw Error('Simulation scenario mismatch');
      time = Number(db.events(run).at(-1)?.recorded)+1;
    }
  } catch (error) { db.close(); throw error; }

  function receipt(t:Ticket) {
    return join(dir,t.step+'-'+t.attempt+'.json');
  }
  function effect(t:Ticket,result:Result):Result {
    if (scenario === 'unknown' && t.step === 'PATCH') throw new SimulatedInterruption(t.step);
    writeFileSync(receipt(t),JSON.stringify({id:t.id,result}),{flag:'wx'});
    if (scenario === 'crash-patch') throw new SimulatedInterruption(t.step);
    return result;
  }
  const refFile = join(dir,'candidate.ref');
  const pullFile = (branch:string) => join(dir,'PUBLISH-'+branch.slice(-1)+'.json');
  const github:GitHubPort = {
    repository:repo,
    main:async()=>baseline,
    ref:async branch=>{
      if (!existsSync(refFile)) return null;
      const ref = JSON.parse(readFileSync(refFile,'utf8'));
      return ref.branch === branch ? ref.sha : null;
    },
    pulls:async branch=>existsSync(pullFile(branch)) ? [JSON.parse(readFileSync(pullFile(branch),'utf8'))] : [],
    createRef:async(branch,sha)=>writeFileSync(refFile,JSON.stringify({branch,sha}),{flag:'wx'}),
    createDraft:async d=>writeFileSync(pullFile(d.branch),JSON.stringify({...d,number:42,state:'open'}),{flag:'wx'})
  };
  const publisher = githubPublisher(github,db,run);
  const adapters:Adapters = {
    Supervisor:async t => t.step === 'PREFLIGHT' ? {type:'ready'} : {type:'reconciled'},
    Scout:async t => t.step === 'SCAN' ?
      {type:'scan',revision:baseline,findings:scenario === 'clean' ? 0 : 1} :
      {type:'mainScan',revision:t.merge!,issue:t.issue!,fixed:true,gate:'OK'},
    Strategist:async t => t.step === 'SELECT' ? {type:'selected',issue} : {type:'retryApproved'},
    Tirion:async t => effect(t,{type:'patched',parent:baseline,branch:'nightguard/local-'+run+'-'+t.attempt,sha:(t.attempt===1?'b':'c').repeat(40)}),
    Publisher:async t => {
      const result = await publisher(t);
      if (scenario === 'crash-publish' && result.type === 'published') throw new SimulatedInterruption(t.step);
      return result;
    },
    Guardian:async t => {
      if (t.step === 'BASELINE') return {type:'baselinePassed'};
      if (t.step === 'LOCAL_CHECK') {
        if (scenario === 'scope') return {type:'scopeViolation'};
        if (scenario === 'exhausted' || (scenario === 'retry' && t.attempt === 1)) return {type:'regression'};
        return {type:'localPassed'};
      }
      return monitorDraft(github,run,t,async () => {
        if (scenario === 'delayed' && db.load(run).failures === 0) return {type:'unavailable'};
        return {type:'analysis',revision:t.candidate!,gate:'OK',newIssues:0,originalFixed:scenario !== 'unverified'};
      });
    },
    // A fixture reports an observed human action. There is no merge capability.
    Observer:async t => ({type:'merged',head:t.candidate!,sha:'d'.repeat(40)})
  };
  const engine = supervisorEngine({store:db,run,adapters,now:()=>time,lookup:async t=>{
    if (t.step === 'PUBLISH') return publisher(t,true);
    if (!existsSync(receipt(t))) return undefined;
    const saved = JSON.parse(readFileSync(receipt(t),'utf8'));
    return saved.id === t.id ? saved.result : undefined;
  }});
  return {
    close:db.close,
    async execute() {
      if (mode === 'restart') await engine.restore();
      let s = await engine.drive();
      while (s.step === 'WAIT') {
        time = s.wakeAt!;
        s = await engine.drive();
      }
      const final = s.step === 'PAUSED' ? s : db.finish(run,time);
      const task = db.task(repo,baseline,issue);
      const events = db.events(run);
      return {scenario,simulation:true,outcome:task?.step ?? final.reason,shift:final.step,
        attempts:db.attempts(baseline,issue,repo).length,
        modelReservations:final.calls,virtualElapsedMs:Number(events.at(-1)?.recorded)-1,
        dispatches:events.filter(e=>e.kind==='dispatch').map(e=>e.state),
        recovered:events.filter(e=>e.kind==='recovered').map(e=>e.prior),
        candidate:task?.candidate,pr:task?.pr,merge:task?.merge,reason:task?.reason};
    }
  };
}
