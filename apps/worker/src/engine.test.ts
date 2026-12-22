import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, {type TestContext} from 'node:test';
import { simulation, type Scenario } from './simulation.js';
import { openSupervisor } from './checkpoints.js';

function workspace(t:TestContext) {
  const dir = mkdtempSync(join(tmpdir(),'ng-engine-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
async function execute(dir:string,scenario:Scenario,mode:'start'|'restart'='start') {
  const session = simulation(dir,scenario,mode);
  try {return await session.execute();} finally {session.close();}
}

test('Omega routes a complete shift in sequence and reopening only rebuilds the report',async t=>{
  const dir=workspace(t);
  const report=await execute(dir,'success');
  assert.equal(report.outcome,'RESOLVED');
  assert.equal(report.shift,'FINISHED');
  assert.deepEqual(report.dispatches,['PREFLIGHT','RECOVER','SCAN','SELECT','BASELINE',
    'PATCH','LOCAL_CHECK','PUBLISH','CLOUD_CHECK','READY_FOR_REVIEW','VERIFY_MAIN']);
  assert.deepEqual(await execute(dir,'success','restart'),report);
});

for (const [scenario,outcome,attempts] of [
  ['clean','IDLE',0],['retry','RESOLVED',2],['exhausted','REJECTED',2],
  ['scope','REJECTED',1],['delayed','RESOLVED',1],['unverified','UNVERIFIED',1]
] as const) {
  test('simulated shift: '+scenario,async t=>{
    const report=await execute(workspace(t),scenario);
    assert.equal(report.outcome,outcome);
    assert.equal(report.attempts,attempts);
    assert.equal(report.modelReservations,attempts);
    assert.equal(report.dispatches.filter(step=>step==='PATCH').length,attempts);
    if (outcome==='REJECTED' || !attempts) assert.ok(!report.dispatches.includes('PUBLISH'));
    if (scenario==='delayed') {
      assert.equal(report.virtualElapsedMs,60000);
      assert.equal(report.dispatches.filter(step=>step==='CLOUD_CHECK').length,2);
    }
    if (scenario==='unverified') assert.ok(!report.dispatches.includes('VERIFY_MAIN'));
  });
}

for (const scenario of ['crash-patch','crash-publish','unknown'] as const) {
  test('recover after worker process exit: '+scenario,async t=>{
    const dir=workspace(t);
    const child=spawnSync(process.execPath,['--input-type=module','-e',`
      const {simulation,SimulatedInterruption}=await import(process.argv[1]);
      const session=simulation(process.argv[2],process.argv[3]);
      try {await session.execute();} catch(error) {
        if (error instanceof SimulatedInterruption) process.exit(73);
        throw error;
      }
    `,new URL('./simulation.js',import.meta.url).href,dir,scenario],{encoding:'utf8',timeout:60000});
    assert.equal(child.status,73,child.stderr);
    const report=await execute(dir,scenario,'restart');
    assert.equal(report.attempts,1);
    assert.equal(report.dispatches.filter(step=>step==='PATCH').length,1);
    if (scenario==='unknown') {
      assert.equal(report.outcome,'PAUSED');
      assert.equal(report.pr,undefined);
      assert.deepEqual(report.recovered,[]);
    } else {
      assert.equal(report.outcome,'RESOLVED');
      assert.deepEqual(report.recovered,[scenario==='crash-patch'?'PATCH':'PUBLISH']);
      assert.equal(report.dispatches.filter(step=>step==='PUBLISH').length,1);
      assert.deepEqual(readdirSync(dir).filter(f=>f.endsWith('.json')).sort((a,b)=>a.localeCompare(b)),
        ['PATCH-1.json','PUBLISH-1.json']);
    }
  });
}

test('a stale Omega plan cannot claim a newer pending assignment',t=>{
  const db=openSupervisor(join(workspace(t),'supervisor.sqlite'));
  try {
    db.begin({run:'r',repository:'repo',deadline:100,drainAt:90,modelLimit:1,publish:false},0);
    const first=db.claim('r',1)!;
    db.complete('r',first,{type:'ready'},2);
    assert.equal(db.claim('r',3,first.id),undefined);
    assert.equal(db.active('r')?.status,'pending');
    assert.throws(()=>db.finish('r',3),/unfinished/);
  } finally {db.close();}
});
