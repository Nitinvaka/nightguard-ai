import { currentRehearsal, scanRehearsal } from './rehearsal.js';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { openSupervisor } from './checkpoints.js';
import { supervisorEngine, type Adapters } from './engine.js';
import { inspectionAdapters } from './inspect.js';
import { githubMain } from './github.js';
import { importer, strategist } from './handoff.js';
import { readImportEvidence } from './import-evidence.js';
import { triageFinding } from './triage.js';
import { checkedEdit, createCandidate, propose } from './remediation.js';
import { compareChecks, inspectPatch, runChecks } from './guardian.js';
import type { Result, Ticket } from './supervisor.js';

type Scan = Extract<Result,{type:'scan'}>;
type Store = ReturnType<typeof openSupervisor>;
export type LocalOptions = {
  root:string; home:string; cli:string;
  rehearsalPR3?:boolean; fixture?:Scan; request?:typeof fetch; proposal?:typeof propose;
};

function localAdapters(store:Store,run:string,options:LocalOptions):Adapters {
  const {root,home,cli,fixture,request} = options;
  const read = inspectionAdapters(store,run,{request});
  const current = async()=>options.rehearsalPR3 ? currentRehearsal(request) : fixture?.revision ?? githubMain(request);
  function target(ticket:Ticket) {
    const scan = store.latestResult(run,'SCAN');
    if (scan?.type !== 'scan' || scan.revision !== ticket.baseline) return;
    const matches = scan.evidence?.issues.filter(f=>f.rule==='typescript:S7773' &&
      f.file===importer && f.line===4 && f.baseline===scan.revision);
    if (matches?.length !== 1 || (ticket.issue && ticket.issue !== matches[0]?.issueKey)) return;
    return matches[0];
  }
  async function approved(t:Ticket) {
    const f=target(t);
    return !!f && strategist(f,readImportEvidence(f,root))==='approve' && await current()===f.baseline;
  }
  return {
    ...read, // Publisher and Observer remain disabled.
    Supervisor:async t=>{
      const state=store.load(run);
      if (state.publish || state.readOnly || state.modelLimit!==2) return {type:'blocked',reason:'Unsafe mode'};
      return t.step==='PREFLIGHT' ? {type:'ready'} : {type:'reconciled'};
    },
    Scout:async t=>options.rehearsalPR3 ? scanRehearsal(request) : fixture ?? read.Scout(t),
    Strategist:async t=>{
      const f=target(t);
      if (!f || store.load(run).publish) return {type:'defer'};
      if (t.step==='SELECT' && store.task(store.load(run).repository,f.baseline,f.issueKey)) return {type:'defer'};
      const decision=await triageFinding(f,readImportEvidence(f,root));
      if (decision!=='approve' || await current()!==f.baseline) return {type:'defer'};
      if (!isAbsolute(cli) || !statSync(cli,{throwIfNoEntry:false})?.isFile())
        throw Error('Set TIRION_CLI to the absolute path of a trusted Tirion executable');
      return t.step==='RETRY' ? {type:'retryApproved'} : {type:'selected',issue:f.issueKey};
    },
    Tirion:async t=>{
      if (t.step!=='PATCH' || store.load(run).publish || !isAbsolute(cli)) return {type:'ambiguous'};
      if (!await approved(t)) return {type:'mainMoved'};
      const name='local-'+run.slice(0,18)+'-'+t.attempt;
      const promptDir=join(home,'proposals',name);
      mkdirSync(promptDir,{recursive:true});
      let answer:string;
      try { answer=(options.proposal ?? propose)(cli,promptDir); }
      catch { throw Error('Tirion did not return a proposal. Inspect the local run before retrying.'); }
      if (!await approved(t)) return {type:'mainMoved'};
      const source=readFileSync(join(root,importer),'utf8');
      try {checkedEdit(source,answer);} catch {return {type:'invalidProposal'};}
      const candidate=createCandidate(root,join(home,name),'nightguard/'+name,t.baseline!,answer);
      return {type:'patched',parent:t.baseline!,sha:candidate.commit,branch:candidate.branch};
    },
    Guardian:async t=>{
      if (!await approved(t)) return {type:'mainMoved'};
      if (t.step==='BASELINE') {
        const {compiled,passed,names}=runChecks(t.baseline!,root);
        return {type:passed?'baselinePassed':'baselineFailed',checks:{compiled,passed,names}};
      }
      const patch=store.latestResult(run,'PATCH');
      const base=store.latestResult(run,'BASELINE');
      if (t.step!=='LOCAL_CHECK' || patch?.type!=='patched' || !patch.branch ||
          patch.sha!==t.candidate || base?.type!=='baselinePassed' || !base.checks) return {type:'ambiguous'};
      const branch=patch.branch;
      const scope=()=>inspectPatch(patch.parent,patch.sha,branch,root);
      if (scope().reason) return {type:'scopeViolation'};
      const candidate=runChecks(patch.sha,root);
      if (scope().reason) return {type:'scopeViolation'};
      if (!await approved(t)) return {type:'mainMoved'};
      const verdict=compareChecks({...base.checks,diagnostic:''},candidate);
      const {compiled,passed,names}=candidate;
      return {type:verdict==='ACCEPT'?'localPassed':'regression',checks:{compiled,passed,names}};
    }
  };
}

export async function localOnce(options:LocalOptions) {
  const {home,fixture}=options;
  if (options.rehearsalPR3 && (fixture || options.proposal)) throw Error('PR rehearsal requires live adapters');
  const run=randomUUID();
  const store=openSupervisor(join(home,'supervisor.sqlite'));
  const now=Date.now();
  try {
    store.begin({run,repository:options.rehearsalPR3?'rehearsal/pr-3':fixture?'fixture/phase5':'Nitinvaka/nightguard-ai',
      publish:false,modelLimit:2,deadline:now+900000,drainAt:now+720000},now);
    const engine=supervisorEngine({store,run,now:Date.now,adapters:localAdapters(store,run,options),
      lookup:async()=>undefined});
    try {
      const state=await engine.drive();
      if (state.step==='WAIT' || state.step==='FINISHED') throw Error('Local inspection incomplete');
      const scan=store.latestResult(run,'SCAN');
      const patch=store.latestResult(run,'PATCH');
      const validation=store.latestResult(run,'LOCAL_CHECK');
      const final=state.step==='PAUSED' || state.step==='BLOCKED'?state:store.finish(run,Date.now());
      return {run,source:options.rehearsalPR3?'live PR #3':fixture?'historical fixture':'live main',publish:false,
        scan,selection:store.latestResult(run,'SELECT'),baseline:store.latestResult(run,'BASELINE'),
        patch,validation,local:validation?.type==='localPassed'?'ACCEPT':state.step,
        outcome:state.step,reason:state.reason,shift:final.step,attempts:state.attempt,
        dispatches:store.events(run).filter(e=>e.kind==='dispatch').map(e=>e.state)};
    } catch (error) {
      store.advance(run,Date.now(),true);
      throw error;
    }
  } finally {store.close();}
}
