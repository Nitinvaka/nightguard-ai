import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitExecutable } from './git-executable.js';
import { inspectPatch } from './guardian.js';
import { openSupervisor } from './checkpoints.js';
import { inspectPublication, publish, type GitHubReader } from './publisher.js';

const repo='Nitinvaka/nightguard-ai';
type Plan={run:string;branch:string;head:string;parent:string};

export function loadPlan(home:string,run:string,head:string):Plan {
  if (!/^[a-f0-9-]{36}$/.test(run) || !/^[a-f0-9]{40}$/.test(head)) throw Error('Invalid approval');
  const db=openSupervisor(join(home,'supervisor.sqlite'));
  try {
    const state=db.load(run);
    const patch=db.latestResult(run,'PATCH');
    const selected=db.latestResult(run,'SELECT');
    const check=db.latestResult(run,'LOCAL_CHECK');
    const scan=db.latestResult(run,'SCAN');
    if (state.repository!==repo || state.step!=='FINISHED' || state.reason!=='UNVERIFIED' ||
        state.publish || state.readOnly || patch?.type!=='patched' || patch.sha!==head ||
        selected?.type!=='selected' || scan?.type!=='scan' || scan.revision!==patch.parent ||
        check?.type!=='localPassed' || !check.checks?.compiled || !check.checks.passed ||
        !check.checks.names.length) throw Error('Missing live Guardian evidence');
    const task=db.task(repo,patch.parent,selected.issue);
    if (!task || task.run!==run || task.candidate!==head || task.step!=='UNVERIFIED' ||
        task.reason!=='publication disabled' || task.resume!=='PUBLISH' ||
        ![1,2].includes(task.attempt) || !patch.branch ||
        patch.branch!=='nightguard/local-'+run.slice(0,18)+'-'+task.attempt)
      throw Error('Candidate does not match the checkpoint');
    return {run,head,parent:patch.parent,branch:patch.branch};
  } finally { db.close(); }
}

// Isolate push from repository hooks, URL rewrites, credential helpers and extra refs.
function pushNew(root:string,plan:Plan,secret:string) {
  isolatedPush(root,plan,'https://github.com/'+repo+'.git',secret);
}

export function isolatedPush(root:string,plan:Plan,destination:string,secret?:string) {
  if (secret && destination!=='https://github.com/'+repo+'.git') throw Error('Invalid destination');
  const git=gitExecutable();
  const dir=mkdtempSync(join(tmpdir(),'nightguard-push-'));
  try {
    const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:tmpdir(),TMP:tmpdir(),
      GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1',
      GIT_TERMINAL_PROMPT:'0',GIT_NO_REPLACE_OBJECTS:'1'};
    const objects=spawnSync(git,['rev-parse','--path-format=absolute','--git-path','objects'],
      {cwd:root,env,encoding:'utf8',windowsHide:true});
    if (objects.status!==0 || spawnSync(git,['init','--bare','--template='],{cwd:dir,env,windowsHide:true}).status!==0)
      throw Error('Cannot prepare isolated push');
    const ref='refs/heads/'+plan.branch;
    const result=spawnSync(git,pushArgs(ref,plan.head,destination),{cwd:dir,windowsHide:true,timeout:60000,
      env:{...env,GIT_ALTERNATE_OBJECT_DIRECTORIES:objects.stdout.trim(),
        NG_AUTH:'Authorization: Basic '+Buffer.from('x-access-token:'+(secret??'')).toString('base64')}});
    if (!secret && result.stderr?.toString().includes('NtCreateDirectoryObject')) throw Error('Sandbox denied Git shell');
    if (result.status!==0) throw Error('Unconfirmed branch creation');
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

export async function controlledDraft(api:GitHubReader,plan:Plan,root:string,home:string,
  secret:string,request:typeof fetch=fetch,push=pushNew,inspect=inspectPatch) {
  const {head,parent,branch,run}=plan;
  if (api.repository!==repo || !/^[a-f0-9-]{36}$/.test(run) ||
      !/^nightguard\/local-[a-f0-9-]{18}-[12]$/.test(branch) ||
      !branch.startsWith('nightguard/local-'+run.slice(0,18)+'-') ||
      ![head,parent].every(x=>/^[a-f0-9]{40}$/.test(x)) || head===parent) throw Error('Invalid plan');
  const draft={repository:repo,head,branch,base:'main',draft:true} as const;
  const claim=join(home,'publication-'+run+'.json');
  const current=await inspectPublication(api,draft,parent);
  if (typeof current!=='string') return current;
  if (existsSync(claim) || current!=='missing') return {type:'ambiguous'} as const;
  function verify() {
    if (inspect(parent,head,branch,root).reason) throw Error('Candidate changed');
  }
  verify();
  writeFileSync(claim,JSON.stringify(plan),{flag:'wx',mode:0o600});
  let confirmed=false;
  const result=await publish({...api,
    async createRef() {
      verify();
      push(root,plan,secret);
      confirmed=true;
    },
    async createDraft() {
      if (!confirmed || await inspectPublication(api,draft,parent)!=='branch') throw Error('Branch not confirmed');
      verify();
      const response=await request('https://api.github.com/repos/'+repo+'/pulls',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},
        body:JSON.stringify({title:'Use Number.parseInt for order quantities',head:branch,base:'main',
          draft:true,maintainer_can_modify:false,body:'NightGuard local checks passed for '+head+
            '. Review the diff and SonarQube results before merging.'})});
      if (response.status!==201) throw Error('Draft creation unconfirmed');
    }
  },draft,parent);
  writeFileSync(claim+'.result',JSON.stringify(result),{flag:'wx'});
  return result;
}

export function pushArgs(ref:string,head:string,destination:string) {
  return ['-c','http.followRedirects=false','--config-env=http.extraHeader=NG_AUTH',
    'push','--no-verify','--no-follow-tags','--force-with-lease='+ref+':',destination,head+':'+ref];
}
