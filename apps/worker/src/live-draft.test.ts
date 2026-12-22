import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { authenticate } from './publisher-auth.js';
import { controlledDraft,loadPlan,isolatedPush,pushArgs } from './live-draft.js';
import { openSupervisor } from './checkpoints.js';
import type { Result } from './supervisor.js';
import type { GitHubReader,Pull } from './publisher.js';

const repository='Nitinvaka/nightguard-ai';
const run='12345678-1234-1234-1234-123456789abc';
const parent='a'.repeat(40);
const head='b'.repeat(40);
const branch='nightguard/local-'+run.slice(0,18)+'-1';
const plan={run,parent,head,branch};
function home(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'nightguard-draft-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('identity and permission checks are GET only and redact credentials',async()=>{
  const {summary}=await authenticate('test-secret',async(url,init)=>{
    assert.equal(init?.method,'GET');
    assert.equal(init.redirect,'error');
    assert.equal(new Headers(init.headers).get('Authorization'),'Bearer test-secret');
    if (String(url).endsWith('/user')) return Response.json({login:'Nitinvaka'});
    if (String(url).endsWith('/main')) return Response.json({ref:'refs/heads/main',object:{type:'commit',sha:parent}});
    return Response.json({full_name:repository,default_branch:'main',archived:false,disabled:false,permissions:{push:true}});
  });
  assert.equal(summary.main,parent);
  assert.ok(!JSON.stringify(summary).includes('test-secret'));
  await assert.rejects(authenticate('x',async()=>Response.json({login:'other'})));
  await assert.rejects(authenticate('x',async()=>new Response(null,{status:401})));
});

test('only the exact live Guardian checkpoint can supply the approval plan',t=>{
  const dir=home(t);
  const db=openSupervisor(join(dir,'supervisor.sqlite'));
  try {
    db.begin({run,repository,deadline:100,drainAt:90,modelLimit:2,publish:false},1);
    const results:Result[]=[{type:'ready'},{type:'reconciled'},{type:'scan',revision:parent,findings:1},
      {type:'selected',issue:'sample'},{type:'baselinePassed'},{type:'patched',parent,sha:head,branch},
      {type:'localPassed',checks:{compiled:true,passed:true,names:['test']}}];
    for (const result of results) db.complete(run,db.claim(run,2)!,result,2);
    db.finish(run,3);
  } finally {db.close();}
  assert.deepEqual(loadPlan(dir,run,head),plan);
  assert.throws(()=>loadPlan(dir,run,parent));
});

function fixture(t:TestContext) {
  const dir=home(t);
  const state={ref:null as string|null,pulls:[] as Pull[],pushes:0,posts:0,main:parent};
  const api:GitHubReader={repository,main:async()=>state.main,ref:async()=>state.ref,pulls:async()=>state.pulls};
  const post:typeof fetch=async(url,init)=>{
    state.posts++;
    assert.equal(url,'https://api.github.com/repos/'+repository+'/pulls');
    assert.equal(init?.method,'POST');
    const body=JSON.parse(String(init.body));
    assert.equal(body.draft,true);
    assert.equal(body.base,'main');
    assert.equal(body.head,branch);
    state.pulls=[{repository,head,branch,base:'main',draft:true,state:'open',number:3}];
    throw Error('response lost');
  };
  const execute=(request=post)=>controlledDraft(api,plan,dir,dir,'test',request,
    ()=>{state.pushes++;state.ref=head;},()=>({current:parent,tip:head,parents:parent,raw:'',reason:null}));
  return {state,execute};
}

test('one draft after a lost response, repeated invocation is read only',async t=>{
  const {execute,state}=fixture(t);
  for (let i=0;i<2;i++) assert.equal((await execute()).type,'published');
  assert.equal(state.posts,1);
  assert.equal(state.pushes,1);
});

test('existing refs and stale main prevent writes',async t=>{
  const {execute,state}=fixture(t);
  state.ref=head;
  assert.equal((await execute()).type,'ambiguous');
  state.ref=null;
  state.main=head;
  assert.equal((await execute()).type,'mainMoved');
  assert.equal(state.pushes+state.posts,0);
});

test('an interrupted draft never sends a second POST even after branch deletion',async t=>{
  const {execute,state}=fixture(t);
  assert.equal((await execute(async()=>new Response(null,{status:403}))).type,'ambiguous');
  state.ref=null;
  assert.equal((await execute()).type,'ambiguous');
  assert.equal(state.pushes,1);
  assert.equal(state.posts,0);
});

import { execFileSync } from 'node:child_process';
import { gitExecutable } from './git-executable.js';

test('real isolated Git push creates a new ref and rejects even a fast-forward update',t=>{
  const root=home(t);
  const destination=home(t);
  const git=(cwd:string,...args:string[])=>execFileSync(gitExecutable(),args,{cwd,encoding:'utf8'}).trim();
  git(root,'init','-q','--template=');
  git(destination,'init','--bare','-q','--template=');
  const commit=()=>{
    git(root,'-c','user.name=test','-c','user.email=test@example.org','commit','--no-gpg-sign','--allow-empty','-qm','test');
    return git(root,'rev-parse','HEAD');
  };
  const first=commit();
  try { isolatedPush(root,{...plan,head:first},destination); }
  catch(error) {
    if (error instanceof Error && error.message==='Sandbox denied Git shell') return t.skip(error.message);
    throw error;
  }
  const second=commit();
  assert.throws(()=>isolatedPush(root,{...plan,head:second},destination),/Unconfirmed/);
  assert.equal(git(destination,'rev-parse','refs/heads/'+branch),first);
});

test('push pins one immutable commit and requires an absent branch',()=>{
  const ref='refs/heads/'+branch;
  const args=pushArgs(ref,head,'origin');
  assert.deepEqual(args.slice(-3),['--force-with-lease='+ref+':','origin',head+':'+ref]);
  assert.ok(!args.includes('--force'));
});
