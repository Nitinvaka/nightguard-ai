import { randomUUID } from 'node:crypto';
import { openSupervisor } from './checkpoints.js';
import { supervisorEngine, type Adapters } from './engine.js';
import { githubMain } from './github.js';
import { inspectMain } from './sonar.js';
import { readImportEvidence } from './import-evidence.js';
import { triageFinding } from './triage.js';
import type { Result } from './supervisor.js';

const repository = 'Nitinvaka/nightguard-ai';
type Store = ReturnType<typeof openSupervisor>;
type Sources = { request?:typeof fetch; evidence?:typeof readImportEvidence };

export function inspectionAdapters(store:Store,run:string,sources:Sources={}):Adapters {
  const request = sources.request ?? fetch;
  const evidence = sources.evidence ?? readImportEvidence;
  const disabled = async ():Promise<never> => { throw Error('Operation disabled during read-only inspection'); };
  return {
    Tirion:disabled, Publisher:disabled, Guardian:disabled, Observer:disabled,
    Supervisor:async ticket=>{
      const state = store.load(run);
      if (!state.readOnly || state.publish || state.calls || state.modelLimit || state.repository !== repository)
        return {type:'blocked',reason:'Invalid inspection configuration'};
      return ticket.step === 'PREFLIGHT' ? {type:'ready'} : {type:'reconciled'};
    },
    Scout:async ticket=>{
      if (ticket.step !== 'SCAN') return disabled();
      const revision = await githubMain(request);
      const {analysis,metrics,issues} = await inspectMain(revision,request);
      if (await githubMain(request) !== revision) throw Error('GitHub main changed during inspection');
      return {type:'scan',revision,findings:issues.length,evidence:{
        analysisId:analysis.key,date:analysis.date,gate:metrics.alert_status ?? null,metrics,
        issues:issues.map(i=>i.finding)
      }};
    },
    Strategist:async ticket=>{
      if (ticket.step !== 'SELECT') return disabled();
      const scan = store.latestResult(run,'SCAN');
      if (scan?.type !== 'scan' || !scan.evidence || scan.revision !== ticket.baseline)
        throw Error('Missing matching Scout evidence');
      const decisions:Extract<Result,{type:'evaluated'}>['decisions'] = [];
      for (const finding of scan.evidence.issues) {
        const decision = await triageFinding(finding,evidence(finding));
        decisions.push({issue:finding.issueKey,decision});
      }
      if (await githubMain(request) !== scan.revision) throw Error('GitHub main changed during triage');
      return {type:'evaluated',revision:scan.revision,analysisId:scan.evidence.analysisId,decisions};
    }
  };
}

export async function inspectOnce(path:string,sources:Sources={}) {
  const store = openSupervisor(path);
  const run = randomUUID();
  const now = Date.now();
  try {
    store.begin({run,repository,readOnly:true,publish:false,modelLimit:0,
      deadline:now+300000,drainAt:now+300000},now);
    try {
      const engine = supervisorEngine({store,run,now:Date.now,
        adapters:inspectionAdapters(store,run,sources),lookup:async()=>undefined});
      const state = await engine.drive();
      if (state.step !== 'IDLE') throw Error('Inspection incomplete: '+state.step);
      const scan = store.latestResult(run,'SCAN');
      const evaluation = store.latestResult(run,'SELECT');
      if (scan?.type !== 'scan' || !scan.evidence) throw Error('Missing scan');
      const decisions = evaluation?.type === 'evaluated' ? evaluation.decisions : [];
      if (decisions.length !== scan.findings || (evaluation?.type === 'evaluated' &&
          (evaluation.revision !== scan.revision || evaluation.analysisId !== scan.evidence.analysisId)))
        throw Error('Incomplete evaluation');
      const findings = scan.evidence.issues.map((finding,i)=>{
        const item = decisions[i];
        if (!item || item.issue !== finding.issueKey) throw Error('Mismatched decision');
        return {...finding,decision:item.decision};
      });
      const final = store.finish(run,Date.now());
      return {run,repository,branch:'main',readOnly:true,revision:scan.revision,
        analysisId:scan.evidence.analysisId,date:scan.evidence.date,qualityGate:scan.evidence.gate,
        unresolved:scan.findings,eligible:findings.filter(f=>f.decision==='approve').length,
        findings,outcome:state.step,shift:final.step,modelReservations:state.calls,
        dispatches:store.events(run).filter(e=>e.kind==='dispatch').map(e=>e.state)};
    } catch (error) {
      // A one-shot inspection has no external writes to reconcile. Release its slot on failure.
      store.advance(run,Date.now(),true);
      throw error;
    }
  } finally {store.close();}
}
