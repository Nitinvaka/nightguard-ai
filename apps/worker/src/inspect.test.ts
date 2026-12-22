import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectOnce } from './inspect.js';
import { openSupervisor } from './checkpoints.js';
import { importer, reviewedBlob } from './handoff.js';
import { start } from './supervisor.js';

const sha='a'.repeat(40);
const project='Nitinvaka_nightguard-ai';
function fixture(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'ng-inspect-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'test.sqlite');
}
function mock(mode:'clean'|'issues'|'stale'|'moved'|'offline'):typeof fetch {
  let reads=0;
  return async (input,init)=>{
    assert.equal(init?.method ?? 'GET','GET');
    const url=new URL(String(input));
    if (url.hostname==='api.github.com') {
      if (mode==='offline') return new Response(null,{status:503});
      return Response.json({ref:'refs/heads/main',object:{type:'commit',
        sha:mode==='moved' && ++reads>1 ? 'b'.repeat(40):sha}});
    }
    assert.equal(url.hostname,'sonarcloud.io');
    assert.equal(url.searchParams.get('branch'),'main');
    if (url.pathname.endsWith('project_analyses/search')) return Response.json({
      analyses:[{key:'A1',revision:mode==='stale'?'b'.repeat(40):sha,date:'2026-12-19'}]});
    if (url.pathname.endsWith('measures/component')) return Response.json({
      component:{key:project,measures:[{metric:'alert_status',value:'OK'}]}});
    const issues=mode==='issues'?['typescript:S7773','typescript:S1126'].map((rule,i)=>({
      key:'issue'+i,rule,component:project+':'+importer,line:4,severity:'MINOR',message:'sample'
    })):[];
    return Response.json({paging:{pageIndex:1,pageSize:100,total:issues.length},issues});
  };
}

test('clean inspection persists a scan and skips triage',async t=>{
  const path=fixture(t);
  const report=await inspectOnce(path,{request:mock('clean')});
  assert.equal(report.outcome,'IDLE');
  assert.equal(report.shift,'FINISHED');
  assert.equal(report.unresolved,0);
  assert.deepEqual(report.dispatches,['PREFLIGHT','RECOVER','SCAN']);
  const store=openSupervisor(path);
  try {
    const scan=store.latestResult(report.run,'SCAN');
    assert.ok(scan?.type==='scan');
    assert.equal(scan.evidence?.metrics?.alert_status,'OK');
    assert.equal(store.latestResult(report.run,'SELECT'),undefined);
  } finally {store.close();}
});

test('Omega persists both decisions without scheduling a patch even when eligible',async t=>{
  const path=fixture(t);
  const report=await inspectOnce(path,{request:mock('issues'),
    evidence:()=>({revision:sha,blob:reviewedBlob,clean:true})});
  assert.equal(report.eligible,1);
  assert.equal(report.modelReservations,0);
  assert.deepEqual(report.dispatches,['PREFLIGHT','RECOVER','SCAN','SELECT']);
  assert.deepEqual(report.findings.map(f=>f.decision),['approve','defer']);
  const store=openSupervisor(path);
  try {
    assert.deepEqual(store.latestResult(report.run,'SELECT'),{type:'evaluated',revision:sha,
      analysisId:'A1',decisions:[{issue:'issue0',decision:'approve'},{issue:'issue1',decision:'defer'}]});
    assert.equal(store.attempts(sha,'issue0',report.repository).length,0);
    assert.equal(store.task(report.repository,sha,'issue0'),undefined);
  } finally {store.close();}
});

test('failed or inconsistent scans never report idle or block a later inspection',async t=>{
  const path=fixture(t);
  for (const mode of ['offline','stale','moved'] as const)
    await assert.rejects(inspectOnce(path,{request:mock(mode)}),/503|does not match|changed/);
  assert.equal((await inspectOnce(path,{request:mock('clean')})).outcome,'IDLE');
});

test('read-only configuration forbids publication and model calls',()=>{
  const config={run:'r',repository:'test',readOnly:true,deadline:10,drainAt:9,publish:false,modelLimit:0};
  assert.throws(()=>start({...config,publish:true}));
  assert.throws(()=>start({...config,modelLimit:1}));
});
