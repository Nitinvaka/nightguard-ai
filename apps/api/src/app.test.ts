import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {supervisorDatabase} from '@nightguard/storage';
import {buildApi} from './app.js';

const repo='Nitinvaka/nightguard-ai',baseline='a'.repeat(40),candidate='b'.repeat(40);
const state={step:'SCAN',attempt:0,calls:0,modelLimit:2,deadline:5000,drainAt:4000,secret:'PRIVATE'};
function fixture(t:TestContext){
  const dir=mkdtempSync(join(tmpdir(),'ng-api-'));
  const path=join(dir,'supervisor.sqlite');
  const store=supervisorDatabase(path);
  const {db}=store;
  const api=buildApi({path});
  t.after(async()=>{await api.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const run=db.prepare('INSERT INTO runs VALUES(?,?,1,1,?)');
  run.run('one',repo,JSON.stringify(state));
  run.run('other','rehearsal/pr-3',JSON.stringify(state));
  db.exec("INSERT INTO events VALUES(1,'one',NULL,NULL,100,'start',NULL,'SCAN',1),(2,'other',NULL,NULL,110,'start',NULL,'SCAN',1)");
  const get=async(route:string)=>{
    const r=await api.inject('/api/v1/'+route);
    assert.equal(r.statusCode,200,r.body);
    assert.equal(r.headers['cache-control'],'no-store');
    assert.doesNotMatch(r.body,/PRIVATE/);
    return r.json();
  };
  return {api,db,get,path};
}

test('live snapshot, repository isolation and gap-safe event polling',async t=>{
  const {get,api,db,path}=fixture(t);
  const version=()=>db.prepare('PRAGMA data_version').get()?.data_version;
  const before=version();
  assert.equal((await get('overview')).scan,null);
  assert.deepEqual((await get('runs')).runs.map((r:{id:string})=>r.id),['one']);
  assert.equal((await api.inject('/api/v1/runs/other')).statusCode,404);
  const replay=buildApi({path,source:'rehearsal'});
  t.after(()=>replay.close());
  assert.equal((await replay.inject('/api/v1/overview')).json().activeRunId,'other');
  const first=await get('runs/one/events');
  assert.equal(first.nextCursor,1);
  db.exec("INSERT INTO events VALUES(3,'one',NULL,NULL,150,'end','SCAN','FINISHED',2)");
  db.prepare("UPDATE runs SET active=0,version=2,snapshot=? WHERE id='one'").run(JSON.stringify({...state,step:'FINISHED'}));
  assert.equal((await get('runs/one')).run.lastSeq,3);
  assert.equal((await get('runs/one/events?limit=1')).hasMore,true);
  assert.equal((await get('runs/one/events?after=1')).events[0].seq,3);
  assert.deepEqual((await get('runs/one/events?after=3')).events,[]);
  assert.equal((await get('runs/one/report')).timing.unknownMs,50);
  assert.equal(version(),before);
});

test('scan metrics, safe locations and revision-bound decisions',async t=>{
  const {db,get,api}=fixture(t);
  const issues=['src/item.ts','C:/PRIVATE'].map((file,i)=>({issueKey:'i'+i,rule:'typescript:S7773',file,baseline}));
  const scan={type:'scan',revision:baseline,findings:2,evidence:{analysisId:'A',date:'2026-12-19',gate:'OK',
    issues,metrics:{bugs:'0',coverage:'83.2',token:'PRIVATE'}}};
  for(const [i,step] of ['SCAN','SELECT'].entries()){
    db.prepare("INSERT INTO assignments VALUES(?,'one',NULL,?,?,'done')").run(step,i,JSON.stringify({step}));
  }
  const put=db.prepare('INSERT OR REPLACE INTO evidence VALUES(?,?,110)');
  put.run('SCAN',JSON.stringify(scan));
  const decision={type:'evaluated',revision:baseline,analysisId:'A',decisions:[{issue:'i0',decision:'approve'}]};
  put.run('SELECT',JSON.stringify(decision));
  const metrics=(await get('overview')).scan.metrics;
  assert.equal(metrics.coverage,83.2);
  assert.equal(metrics.bugs,0);
  assert.equal(metrics.ncloc,null);
  assert.equal((await get('runs/one/findings?limit=1')).findings[0].decision,'approve');
  assert.equal((await get('runs/one/findings?after=1')).findings[0].file,null);
  put.run('SELECT',JSON.stringify({...decision,analysisId:'B'}));
  assert.equal((await get('runs/one/findings')).findings[0].decision,null);
  put.run('SCAN',JSON.stringify({...scan,findings:0}));
  assert.equal((await api.inject('/api/v1/overview')).statusCode,503);
});

test('opaque task lookup and candidate-bound checks',async t=>{
  const {db,get}=fixture(t);
  const id=JSON.stringify([repo,baseline,'issue']);
  db.prepare('INSERT INTO tasks VALUES(?,?,?,?,?)').run(id,repo,baseline,'issue',
    JSON.stringify({...state,run:'one',candidate,step:'PAUSED',attempt:1}));
  db.prepare("INSERT INTO run_tasks VALUES('one',?)").run(id);
  db.prepare("INSERT INTO attempts VALUES(?,1,'one',?,'PAUSED')").run(id,candidate);
  db.prepare("INSERT INTO assignments VALUES('job','one',?,2,?,'done')").run(id,JSON.stringify({step:'LOCAL_CHECK',candidate}));
  db.prepare("INSERT INTO evidence VALUES('job',?,120)").run(JSON.stringify({checks:{compiled:true,passed:true,names:['PRIVATE']}}));
  const task=(await get('runs/one/report')).tasks[0];
  assert.match(task.id,/^[a-f0-9]{64}$/);
  const detail=await get('tasks/'+task.id);
  assert.equal(detail.attempts[0].checks.testCount,1);
  assert.equal(detail.cloud,null);
  assert.equal((await get('overview')).pausedTasks,1);
  db.prepare('UPDATE attempts SET candidate=?').run(baseline);
  assert.equal((await get('tasks/'+task.id)).attempts[0].checks,null);
});

test('rejects invalid requests, unknown tasks and writes',async t=>{
  const {api}=fixture(t);
  for(const route of ['runs?limit=0','runs?limit=101','runs?after=-1','runs?after=9007199254740992',
    'runs?limit=1&limit=2','overview?path=PRIVATE','tasks/raw','runs/a%2Fb']){
    assert.equal((await api.inject('/api/v1/'+route)).statusCode,400,route);
  }
  assert.equal((await api.inject('/api/v1/tasks/'+'0'.repeat(64))).statusCode,404);
  assert.equal((await api.inject({method:'POST',url:'/api/v1/runs'})).statusCode,404);
  assert.equal((await api.inject('/health')).json().ok,true);
});

test('missing and incompatible files fail without initialization or path disclosure',async t=>{
  const {path}=fixture(t);
  const file=path+'PRIVATE';
  const api=buildApi({path:file});
  t.after(()=>api.close());
  for(const present of [false,true]){
    if(present)writeFileSync(file,'PRIVATE');
    const r=await api.inject('/api/v1/overview');
    assert.equal(r.statusCode,503);
    assert.deepEqual(r.json(),{error:'dashboard_unavailable'});
    assert.equal(existsSync(file),present);
  }
});

test('explicit source routes isolate PR #3 and fail closed when the archive is missing',async t=>{
  const {path,api}=fixture(t);
  const dual=buildApi({path},{path,source:'rehearsal'});
  const missing=buildApi({path},{path:path+'.missing',source:'rehearsal'});
  t.after(async()=>{await dual.close();await missing.close();});
  assert.equal((await dual.inject('/api/v1/live/overview')).json().activeRunId,'one');
  assert.equal((await dual.inject('/api/v1/rehearsal/overview')).json().activeRunId,'other');
  assert.equal((await dual.inject('/api/v1/rehearsal/runs/one')).statusCode,404);
  assert.equal((await dual.inject('/api/v1/live/runs/other')).statusCode,404);
  assert.equal((await dual.inject('/api/v1/rehearsal/overview?path=test')).statusCode,400);
  assert.equal((await missing.inject('/api/v1/rehearsal/overview')).statusCode,503);
  assert.equal((await missing.inject('/api/v1/live/overview')).statusCode,200);
  assert.equal((await api.inject('/api/v1/rehearsal/overview')).statusCode,404);
});
