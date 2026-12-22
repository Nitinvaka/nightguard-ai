import type { Finding } from '@nightguard/contracts';

/** Pure decisions only. Persist the returned snapshot before dispatching its assignment. */
export type Step = 'PREFLIGHT' | 'RECOVER' | 'SCAN' | 'SELECT' | 'IDLE' | 'BASELINE'
  | 'PATCH' | 'LOCAL_CHECK' | 'RETRY' | 'PUBLISH' | 'CLOUD_CHECK' | 'WAIT'
  | 'READY_FOR_REVIEW' | 'VERIFY_MAIN' | 'DEFERRED' | 'REJECTED' | 'SUPERSEDED'
  | 'PAUSED' | 'UNVERIFIED' | 'CLOSED_UNMERGED' | 'RESOLVED' | 'BLOCKED' | 'FINISHED';

export type Shift = 'PREFLIGHT' | 'RECOVER' | 'SCAN' | 'SELECT' | 'ACTIVE' | 'IDLE'
  | 'DRAIN' | 'FINISHED' | 'BLOCKED';

export type Config = Readonly<{
  run: string; repository: string; deadline: number; drainAt: number;
  modelLimit: number; publish: boolean;
  readOnly?:boolean;
  claimed?: readonly string[];
}>;

export type Snapshot = Readonly<Config & {
  step: Step; version: number; calls: number; attempt: 0 | 1 | 2;
  baseline?: string; issue?: string; candidate?: string; merge?: string;
  previousCandidate?: string; pr?: number; reason?: string;
  resume?: Step; wakeAt?: number; failures: number;
}>;

const actors = {
  PREFLIGHT:'Supervisor', RECOVER:'Supervisor', SCAN:'Scout', SELECT:'Strategist',
  BASELINE:'Guardian', PATCH:'Tirion', LOCAL_CHECK:'Guardian', RETRY:'Strategist',
  PUBLISH:'Publisher', CLOUD_CHECK:'Guardian', READY_FOR_REVIEW:'Observer',
  VERIFY_MAIN:'Scout'
} as const;
type Work = keyof typeof actors;
export type Ticket = Readonly<{
  id:string; actor:typeof actors[Work]; step:Work; attempt:number;
  baseline?:string; issue?:string; candidate?:string; merge?:string; pr?:number;
}>;

export type Result =
  | {type:'ready' | 'reconciled' | 'defer'
      | 'retryApproved' | 'scopeViolation'
      | 'invalidProposal' | 'closed' | 'mainMoved' | 'ambiguous' | 'authDenied'}
  | {type:'blocked'; reason:string}
  | {type:'scan'; revision:string; findings:number; evidence?:{
      analysisId:string; date:string; gate:string|null; issues:Finding[]; metrics?:Record<string,string|null>
    }}
  | {type:'evaluated'; revision:string; analysisId:string;
      decisions:{issue:string; decision:'approve'|'defer'}[]}
  | {type:'selected'; issue:string}
  | {type:'baselinePassed'|'baselineFailed'|'localPassed'|'regression';
      checks?:{compiled:boolean;passed:boolean;names:string[]}}
  | {type:'patched'; parent:string; sha:string; branch?:string}
  | {type:'published'; pr:number; head:string; base:string}
  | {type:'analysis'; revision:string; gate:'OK'|'ERROR'|'NONE'; newIssues:number; originalFixed:boolean}
  | {type:'merged'; head:string; sha:string}
  | {type:'mainScan'; revision:string; issue:string; fixed:boolean; gate:'OK'|'ERROR'|'NONE'}
  | {type:'unavailable'; retryAfterMs?:number};

const sha = /^[0-9a-f]{40}$/;
const minute = 60_000;
const terminal:readonly Step[] = ['DEFERRED','REJECTED','SUPERSEDED','CLOSED_UNMERGED','RESOLVED'];

export function start(config:Config):Snapshot {
  if (!config.run || !config.repository || !Number.isSafeInteger(config.deadline) ||
      !Number.isSafeInteger(config.drainAt) || config.drainAt > config.deadline ||
      !Number.isSafeInteger(config.modelLimit) ||
      (config.readOnly ? config.modelLimit !== 0 || config.publish : config.modelLimit < 1)) {
    throw Error('Invalid supervisor configuration');
  }
  return {...config,step:'PREFLIGHT',version:0,calls:0,attempt:0,failures:0};
}

export function shift(s:Snapshot, now:number):Shift {
  if (s.step === 'FINISHED' || now >= s.deadline) return 'FINISHED';
  if (s.step === 'BLOCKED' || s.step === 'PAUSED') return 'BLOCKED';
  if (now >= s.drainAt) return 'DRAIN';
  switch (s.step) {
    case 'PREFLIGHT': case 'RECOVER': case 'SCAN': case 'SELECT': case 'IDLE': return s.step;
    default: return 'ACTIVE';
  }
}

function move(s:Snapshot,step:Step,extra:Partial<Snapshot>={}):Snapshot {
  const next = {...s,step,version:s.version+1,resume:undefined,wakeAt:undefined,reason:undefined,
    failures:0,...extra};
  // Persist optional fields consistently across JSON round trips.
  return Object.fromEntries(Object.entries(next).filter(([,value])=>value !== undefined)) as Snapshot;
}

function drainingBlocks(step:Step) {
  return ['SCAN','SELECT','IDLE','BASELINE','RETRY'].includes(step);
}

// Clock events are supplied by the host. A reserved PATCH is never silently reissued.
export function tick(s:Snapshot, now:number, stop=false):Snapshot {
  if (s.step === 'FINISHED' || s.step === 'BLOCKED' || s.step === 'PAUSED' ||
      s.step === 'UNVERIFIED' || terminal.includes(s.step)) return s;
  if (stop || now >= s.deadline || (now >= s.drainAt && drainingBlocks(s.resume ?? s.step))) {
    return move(s,s.issue ? 'UNVERIFIED' : 'FINISHED',{
      resume:s.resume ?? s.step,reason:stop ? 'stopped' : now >= s.deadline ? 'deadline' : 'draining'
    });
  }
  if ((s.step === 'WAIT' || s.step === 'IDLE') && now >= (s.wakeAt ?? Infinity)) {
    return move(s,s.resume ?? 'SCAN',{failures:s.failures});
  }
  return s;
}

export function assignment(s:Snapshot,now:number):Ticket | undefined {
  if (tick(s,now) !== s || !Object.hasOwn(actors,s.step)) return;
  const step = s.step as Work;
  return {id:JSON.stringify([s.repository,s.run,s.version,step]),actor:actors[step],step,
    attempt:s.attempt,baseline:s.baseline,issue:s.issue,candidate:s.candidate,merge:s.merge,pr:s.pr};
}

function wait(s:Snapshot,now:number,delay?:number) {
  const backoff = [1,2,4][s.failures] ?? 30;
  const ms = delay !== undefined && Number.isSafeInteger(delay) && delay > 0 ? delay : backoff*minute;
  return move(s,'WAIT',{resume:s.step,wakeAt:Math.min(s.deadline,now+ms),failures:s.failures+1});
}

function reserve(s:Snapshot,now:number):Snapshot {
  if (s.attempt >= 2) return move(s,'REJECTED',{reason:'attempt limit'});
  if (now >= s.drainAt || s.calls >= s.modelLimit) {
    return move(s,'UNVERIFIED',{resume:s.step,reason:'time or model budget exhausted'});
  }
  return move(s,'PATCH',{attempt:s.attempt === 0 ? 1 : 2,calls:s.calls+1,
    previousCandidate:s.candidate,candidate:undefined,pr:undefined});
}

function failed(s:Snapshot, reason:string) {
  return move(s,s.attempt === 1 ? 'RETRY' : 'REJECTED',{reason});
}

function pause(s:Snapshot,reason:string) {
  return move(s,'PAUSED',{resume:s.step,reason});
}

/** Invalid or late deliveries leave the snapshot unchanged. The caller audits ignored deliveries. */
export function receive(s:Snapshot,ticket:Ticket,result:Result,now:number):Snapshot {
  const current = tick(s,now);
  if (current !== s) return current;
  const expected = assignment(s,now);
  if (!expected || (Object.keys(expected) as (keyof Ticket)[]).some(k=>ticket[k] !== expected[k])) return s;
  const kind = result.type;
  if (kind === 'authDenied' || kind === 'ambiguous') return pause(s,kind);
  if (kind === 'unavailable') {
    if (s.step === 'PATCH' || s.step === 'PUBLISH') return pause(s,'reconcile external effect');
    return wait(s,now,result.retryAfterMs);
  }
  if (kind === 'mainMoved' && s.issue && !s.merge && s.step !== 'READY_FOR_REVIEW')
    return move(s,'SUPERSEDED',{reason:kind});
  if (kind === 'scopeViolation' && s.attempt > 0 && !s.merge) return move(s,'REJECTED',{reason:kind});

  switch (s.step) {
    case 'PREFLIGHT':
      if (kind === 'ready') return move(s,'RECOVER');
      if (kind === 'blocked') return move(s,'BLOCKED',{reason:result.reason});
      break;
    case 'RECOVER':
      if (kind === 'reconciled') return tick(move(s,'SCAN'),now);
      break;
    case 'SCAN':
      if (kind === 'scan' && s.readOnly && (!result.evidence?.analysisId ||
          result.evidence.issues.length !== result.findings ||
          result.evidence.issues.some(f=>f.baseline !== result.revision))) return s;
      if (kind === 'scan' && sha.test(result.revision) && Number.isSafeInteger(result.findings) && result.findings >= 0)
        return result.findings ? move(s,'SELECT',{baseline:result.revision}) :
          move(s,'IDLE',{baseline:result.revision,wakeAt:Math.min(s.deadline,now+15*minute)});
      break;
    case 'SELECT':
      if (s.readOnly) {
        if (kind !== 'evaluated' || result.revision !== s.baseline) return s;
        return move(s,'IDLE',{wakeAt:Math.min(s.deadline,now+15*minute)});
      }
      if (kind === 'selected' && result.issue.trim()) {
        const key = JSON.stringify([s.repository,s.baseline,result.issue]);
        if (s.claimed?.includes(key)) return s;
        return move(s,'BASELINE',{issue:result.issue,claimed:[...(s.claimed ?? []),key]});
      }
      if (kind === 'defer') return move(s,'IDLE',{wakeAt:Math.min(s.deadline,now+15*minute)});
      break;
    case 'BASELINE':
      if (kind === 'baselinePassed') return reserve(s,now);
      if (kind === 'baselineFailed' || kind === 'defer') return move(s,'DEFERRED',{reason:kind});
      break;
    case 'PATCH':
      if (kind === 'invalidProposal') return failed(s,kind);
      if (kind === 'patched') {
        if (result.parent !== s.baseline || !sha.test(result.sha) || result.sha === s.baseline ||
            result.sha === s.previousCandidate) return pause(s,'conflicting candidate');
        return move(s,'LOCAL_CHECK',{candidate:result.sha});
      }
      break;
    case 'LOCAL_CHECK':
      if (kind === 'regression') return failed(s,kind);
      if (kind === 'localPassed') return s.publish ? move(s,'PUBLISH') :
        move(s,'UNVERIFIED',{resume:'PUBLISH',reason:'publication disabled'});
      break;
    case 'RETRY':
      if (kind === 'retryApproved') return reserve(s,now);
      if (kind === 'defer') return move(s,'DEFERRED',{reason:kind});
      break;
    case 'PUBLISH':
      if (kind === 'published') {
        if (result.head !== s.candidate || result.base !== s.baseline ||
            !Number.isSafeInteger(result.pr) || result.pr < 1) return pause(s,'conflicting PR');
        return move(s,'CLOUD_CHECK',{pr:result.pr});
      }
      break;
    case 'CLOUD_CHECK':
      if (kind === 'closed') return move(s,'CLOSED_UNMERGED');
      if (kind === 'merged') return observeMerge(s,result);
      if (kind === 'regression') return failed(s,kind);
      if (kind === 'analysis') {
        if (result.revision !== s.candidate || result.gate === 'NONE') return wait(s,now);
        if (result.gate !== 'OK' || result.newIssues !== 0) return pause(s,'classify cloud failure');
        if (result.originalFixed !== true) return move(s,'UNVERIFIED',{resume:s.step,reason:'missing original issue proof'});
        return move(s,'READY_FOR_REVIEW');
      }
      break;
    case 'READY_FOR_REVIEW':
      if (kind === 'closed') return move(s,'CLOSED_UNMERGED');
      if (kind === 'merged') return observeMerge(s,result);
      break;
    case 'VERIFY_MAIN':
      if (kind === 'mainScan') {
        if (result.revision !== s.merge || result.issue !== s.issue || result.gate === 'NONE') return wait(s,now);
        return result.fixed === true && result.gate === 'OK' ? move(s,'RESOLVED') :
          move(s,'UNVERIFIED',{resume:s.step,reason:'main did not confirm resolution'});
      }
  }
  return s;
}

function observeMerge(s:Snapshot,result:Extract<Result,{type:'merged'}>) {
  if (result.head !== s.candidate || !sha.test(result.sha) || result.sha === s.baseline)
    return pause(s,'unrecognized merge');
  return move(s,'VERIFY_MAIN',{merge:result.sha});
}

/** Dispatch only after the executor reconciles its durable assignment on restart. */
export function recover(s:Snapshot,now:number,disposition:'unstarted'|'unknown'|'completed',
  completed?:Readonly<{ticket:Ticket; result:Result}>):Snapshot {
  const current = tick(s,now);
  if (current !== s || !assignment(s,now)) return current;
  if (disposition === 'completed') {
    if (!completed) return pause(s,'missing recovery evidence');
    const next = receive(s,completed.ticket,completed.result,now);
    return next === s ? pause(s,'unmatched recovery evidence') : next;
  }
  if (disposition === 'unknown' && (s.step === 'PATCH' || s.step === 'PUBLISH'))
    return pause(s,'reconcile external effect');
  return s;
}

/** Reattach a saved task only after the new shift has acquired its lock and passed preflight.
 * Interrupted writes must be reconciled against their original ticket before reattachment.
 */
export function resumeTask(run:Snapshot,saved:Snapshot,now:number):Snapshot {
  if (run.readOnly || saved.readOnly || run.step !== 'RECOVER' || run.repository !== saved.repository || run.run === saved.run ||
      !saved.issue || now >= run.deadline) return run;
  const step = saved.step === 'READY_FOR_REVIEW' ? saved.step :
    saved.step === 'UNVERIFIED' ? saved.resume : undefined;
  if (!step || step === 'PATCH' || (step === 'PUBLISH' &&
      (!run.publish || saved.reason !== 'publication disabled'))) return run;
  const claimed = [...new Set([...(run.claimed ?? []),...(saved.claimed ?? [])])];
  return tick(move({...saved,run:run.run,deadline:run.deadline,drainAt:run.drainAt,
    publish:run.publish,modelLimit:run.modelLimit,calls:run.calls,version:run.version,claimed},step),now);
}

/** Called after the host archives the task or transfers its PR to the review watch list. */
export function nextTask(s:Snapshot,now:number):Snapshot {
  if (!terminal.includes(s.step) && s.step !== 'READY_FOR_REVIEW' && s.step !== 'UNVERIFIED') return s;
  const {run,repository,deadline,drainAt,modelLimit,publish,calls,version,claimed} = s;
  return {...start({run,repository,deadline,drainAt,modelLimit,publish,claimed}),calls,version:version+1,
    step:now >= drainAt ? 'FINISHED' : 'SCAN'};
}
