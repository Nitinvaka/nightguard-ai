import type { Result, Snapshot, Ticket } from './supervisor.js';

type Draft = {repository:string; branch:string; head:string; base:'main'; draft:true};
export type Pull = Omit<Draft,'base'|'draft'> & {
  number:number; base:string; draft:boolean; state:'open'|'closed'|'merged'
};

// Bound to one repository. No update, force-push, ready-for-review or merge operations.
export interface GitHubReader {
  readonly repository:string;
  main():Promise<string>;
  ref(branch:string):Promise<string|null>;
  // Include all pages and all states for this head branch.
  pulls(branch:string):Promise<Pull[]>;
}
export interface GitHubPort extends GitHubReader {
  createRef(branch:string,sha:string):Promise<void>;
  createDraft(request:Draft):Promise<void>;
}

export function approvedDraft(s:Snapshot,t:Ticket,patch?:Result,check?:Result):Draft|undefined {
  const branch = 'nightguard/local-'+s.run.slice(0,18)+'-'+s.attempt;
  if (!s.publish || s.readOnly || s.step !== 'PUBLISH' || t.actor !== 'Publisher' ||
      t.step !== s.step || !s.issue || t.issue !== s.issue || !s.attempt || t.attempt !== s.attempt ||
      !s.candidate || !s.baseline || s.baseline === s.candidate ||
      ![s.baseline,s.candidate].every(value=>/^[a-f0-9]{40}$/.test(value)) ||
      t.candidate !== s.candidate || t.baseline !== s.baseline ||
      !/^nightguard\/local-[a-zA-Z0-9_-]+-[12]$/.test(branch) ||
      patch?.type !== 'patched' || patch.sha !== s.candidate || patch.parent !== s.baseline ||
      patch.branch !== branch || check?.type !== 'localPassed' ||
      (check.checks && (!check.checks.compiled || !check.checks.passed))) return;
  return {repository:s.repository,branch,head:s.candidate,base:'main',draft:true};
}

export async function inspectPublication(api:GitHubReader,d:Draft,base:string):Promise<Result|'missing'|'branch'> {
  const pulls = await api.pulls(d.branch);
  const head = await api.ref(d.branch);
  if (await api.main() !== base) return {type:'mainMoved'};
  if (!pulls.length && head === null) return 'missing';
  if (head !== d.head) return {type:'ambiguous'};
  if (!pulls.length) return 'branch';
  const p = pulls[0]!;
  if (pulls.length !== 1 || p.repository !== d.repository || p.branch !== d.branch ||
      p.head !== head || p.base !== d.base || p.state !== 'open' || p.draft !== true ||
      !Number.isSafeInteger(p.number) || p.number < 1) return {type:'ambiguous'};
  return {type:'published',pr:p.number,head,base};
}

// Lost acknowledgements are resolved by observation. Never repeat a write on restore.
export async function publish(api:GitHubPort,d:Draft|undefined,base:string,recover=false):Promise<Result> {
  if (!d || d.repository !== api.repository) return {type:'scopeViolation'};
  try {
    let state = await inspectPublication(api,d,base);
    if (typeof state !== 'string') return state;
    if (recover) return {type:'ambiguous'};
    if (state === 'missing') {
      await api.createRef(d.branch,d.head).catch(()=>undefined);
      state = await inspectPublication(api,d,base);
      if (typeof state !== 'string') return state;
    }
    if (state === 'branch') {
      await api.createDraft(d).catch(()=>undefined);
      const result = await inspectPublication(api,d,base);
      if (typeof result !== 'string') return result;
    }
  } catch {
    // Remote state could not be established.
  }
  return {type:'ambiguous'};
}

type Store = ReturnType<typeof import('./checkpoints.js').openSupervisor>;

export function githubPublisher(api:GitHubPort,store:Store,run:string) {
  return async (t:Ticket,recover=false):Promise<Result> => {
    const job = store.active(run);
    if (job?.status !== 'sent' || job.ticket.id !== t.id) return {type:'scopeViolation'};
    const s = store.load(run);
    const draft = approvedDraft(s,t,store.latestResult(run,'PATCH'),store.latestResult(run,'LOCAL_CHECK'));
    return publish(api,draft,s.baseline ?? '',recover);
  };
}

export async function monitorDraft(api:GitHubReader,run:string,t:Ticket,read:(pr:number)=>Promise<Extract<Result,{type:'analysis'|'unavailable'}>>):Promise<Result> {
  if (t.step !== 'CLOUD_CHECK' || !t.pr || !t.baseline || !t.candidate) return {type:'ambiguous'};
  const d:Draft = {repository:api.repository,branch:'nightguard/local-'+run.slice(0,18)+'-'+t.attempt,head:t.candidate,base:'main',draft:true};
  const verify = async () => {
    const state = await inspectPublication(api,d,t.baseline!);
    if (typeof state === 'string') return {type:'ambiguous'} as const;
    if (state.type !== 'published') return state;
    if (state.pr !== t.pr) return {type:'ambiguous'} as const;
  };
  try {
    const mismatch = await verify();
    if (mismatch) return mismatch;
    const result = await read(t.pr);
    return await verify() ?? result;
  } catch {
    return {type:'unavailable'};
  }
}
