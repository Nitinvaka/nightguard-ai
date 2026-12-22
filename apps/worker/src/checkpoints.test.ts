import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import test, {type TestContext} from 'node:test';
import { openSupervisor } from './checkpoints.js';
import type { Result } from './supervisor.js';

const repo='NightGuard', base='a'.repeat(40), sha='b'.repeat(40);
const config={run:'R1',repository:repo,deadline:600000,drainAt:500000,modelLimit:4,publish:true};
const patch = {type:'patched',parent:base,sha} as const;
const publication = {type:'published',head:sha,base,pr:7} as const;

test('refuses an existing unrelated database without changing its schema',t=>{
  const dir = mkdtempSync(join(tmpdir(),'ng-legacy-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'legacy.sqlite');
  const legacy = new DatabaseSync(path);
  try {
    legacy.exec('CREATE TABLE attempts(task TEXT)');
    assert.throws(()=>openSupervisor(path),/Unsupported supervisor schema/);
    assert.equal(legacy.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get()?.n,1);
  } finally {legacy.close();}
});
function fixture(t:TestContext) {
  const dir = mkdtempSync(join(tmpdir(),'ng-supervisor-'));
  const path = join(dir,'supervisor.sqlite');
  let db = openSupervisor(path);
  t.after(()=>{ db.close(); rmSync(dir,{recursive:true,force:true}); });
  db.begin(config,0);
  function send(result:Result,now=1,run='R1') {
    const ticket = db.claim(run,now);
    assert.ok(ticket,'expected dispatch for '+db.load(run).step);
    return db.complete(run,ticket,result,now);
  }
  function prepare() {
    send({type:'ready'});
    send({type:'reconciled'});
    send({type:'scan',revision:base,findings:1});
    send({type:'selected',issue:'S1'});
  }
  return {
    path, get db(){return db;}, send, prepare,
    reopen(){ db.close(); db=openSupervisor(path); },
    offline(action:()=>void) {
      db.close();
      try { action(); } finally {db=openSupervisor(path);}
    },
    reserve(){prepare();send({type:'baselinePassed'});},
    attempts(){return db.attempts(base,'S1',repo);}
  };
}

test('one active run per repository and one dispatch per assignment across connections',t=>{
  const f=fixture(t);
  const other=openSupervisor(f.path);
  try {
    assert.throws(()=>other.begin({...config,run:'other'},0),/UNIQUE/);
    const ticket=f.db.claim('R1',1)!;
    assert.equal(other.claim('R1',1),undefined);
    other.complete('R1',ticket,{type:'ready'},2);
    const version=other.load('R1').version;
    assert.equal(f.db.complete('R1',ticket,{type:'ready'},3).version,version);
    assert.equal(f.db.events('R1').at(-1)?.kind,'ignored');
    assert.deepEqual(other.evidence(ticket.id),{type:'ready'});
  } finally {other.close();}
});

test('pending patch survives reopening and recovered commit advances exactly once',t=>{
  const f=fixture(t);
  f.reserve();
  const pending=f.db.active('R1')!;
  f.reopen();
  const ticket=f.db.claim('R1',2)!;
  assert.deepEqual(ticket,pending.ticket);
  f.reopen();
  assert.equal(f.db.claim('R1',3),undefined);
  const s=f.db.reconcile('R1',ticket,4,patch);
  assert.equal(s.step,'LOCAL_CHECK');
  assert.equal(s.calls,1);
  assert.equal(f.attempts().length,1);
  assert.equal(f.attempts()[0]?.candidate,sha);
  f.reopen();
  assert.equal(f.db.reconcile('R1',ticket,5,patch).version,s.version);
  assert.equal(f.db.claim('R1',6)?.actor,'Guardian');
  assert.equal(f.db.events('R1').filter(e=>e.kind==='recovered').length,1);
});

test('ambiguous patch pauses instead of invoking Tirion again',t=>{
  const f=fixture(t);
  f.reserve();
  const ticket=f.db.claim('R1',2)!;
  f.reopen();
  assert.equal(f.db.reconcile('R1',ticket,3).step,'PAUSED');
  assert.equal(f.db.claim('R1',4),undefined);
  assert.equal(f.attempts().length,1);
  assert.throws(()=>f.db.begin({...config,run:'R2'},5),/UNIQUE/);
});

test('a worker exiting without closing SQLite leaves the dispatch durable',t=>{
  const f=fixture(t);
  f.reserve();
  f.offline(()=>{
    const child = spawnSync(process.execPath,['--input-type=module','-e',`
    const {openSupervisor} = await import(process.argv[1]);
    const store = openSupervisor(process.argv[2]);
    const ticket = store.claim('R1',2);
    process.exit(ticket?.step === 'PATCH' ? 73 : 74);
  `,new URL('./checkpoints.js',import.meta.url).href,f.path],{encoding:'utf8',timeout:15000});
    assert.equal(child.status,73,child.stderr);
  });
  assert.equal(f.db.active('R1')?.status,'sent');
  assert.equal(f.db.claim('R1',3),undefined);
  assert.equal(f.attempts().length,1);
});

test('recovered publication reuses the PR and does not repeat the push',t=>{
  const f=fixture(t);
  f.reserve(); f.send(patch); f.send({type:'localPassed'});
  const ticket=f.db.claim('R1',2)!;
  f.reopen();
  assert.equal(f.db.reconcile('R1',ticket,3,publication).pr,7);
  assert.equal(f.db.claim('R1',4)?.step,'CLOUD_CHECK');
  assert.deepEqual(f.db.evidence(ticket.id),publication);
});

test('restart and late results cannot reset the two-attempt limit',t=>{
  const f=fixture(t);
  f.reserve(); f.send(patch);
  const old=f.db.claim('R1',1)!;
  f.db.complete('R1',old,{type:'regression'},1);
  f.reopen();
  f.send({type:'retryApproved'});
  f.reopen();
  const second=f.db.claim('R1',2)!;
  assert.equal(second.attempt,2);
  assert.equal(f.db.complete('R1',old,{type:'localPassed'},3).step,'PATCH');
  assert.equal(f.db.complete('R1',second,{type:'invalidProposal'},4).step,'REJECTED');
  assert.deepEqual(f.attempts().map(a=>a.number),[1,2]);
  assert.equal(f.attempts()[0]?.candidate,sha);
  f.db.release('R1',5);
  f.db.advance('R1',config.deadline);
  f.db.begin({...config,run:'R2',deadline:1400000,drainAt:1200000},700000);
  for (const r of [{type:'ready'},{type:'reconciled'},{type:'scan',revision:base,findings:1}] as const)
    f.send(r,700001,'R2');
  assert.equal(f.send({type:'selected',issue:'S1'},700002,'R2').step,'SELECT');
  assert.equal(f.attempts().length,2);
});

test('wait retains wake time, parked scan resumes in a later shift without new patch',t=>{
  const f=fixture(t);
  f.reserve(); f.send(patch); f.send({type:'localPassed'}); f.send(publication);
  f.send({type:'unavailable'},5);
  f.reopen();
  assert.equal(f.db.claim('R1',60004),undefined);
  assert.equal(f.db.claim('R1',60005)?.step,'CLOUD_CHECK');
  assert.equal(f.db.advance('R1',600000).step,'UNVERIFIED');
  f.db.release('R1',600000);
  f.reopen();
  f.db.begin({...config,run:'R2',deadline:1400000,drainAt:1200000},700000);
  f.send({type:'ready'},700001,'R2');
  const resumed=f.db.resume('R2',base,'S1',700002);
  assert.equal(resumed.step,'CLOUD_CHECK');
  assert.equal(resumed.candidate,sha);
  assert.equal(resumed.calls,0);
  assert.equal(f.attempts().length,1);
});

test('interrupted reads get a fresh ticket and stale evidence is ignored',t=>{
  const f=fixture(t);
  const first=f.db.claim('R1',0)!;
  f.reopen();
  f.db.reconcile('R1',first,1);
  const second=f.db.claim('R1',2)!;
  assert.notEqual(first.id,second.id);
  assert.equal(f.db.complete('R1',first,{type:'ready'},3).step,'PREFLIGHT');
  assert.equal(f.db.complete('R1',second,{type:'ready'},4).step,'RECOVER');
});

test('failure inserting a checkpoint event rolls back evidence, ticket and attempt together',t=>{
  const f=fixture(t);
  f.prepare();
  const ticket=f.db.claim('R1',1)!;
  const probe=new DatabaseSync(f.path);
  try {
    probe.exec("CREATE TRIGGER fail_event BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'injected failure'); END");
    assert.throws(()=>f.db.complete('R1',ticket,{type:'baselinePassed'},2),/injected failure/);
    probe.exec('DROP TRIGGER fail_event');
  } finally {probe.close();}
  f.reopen();
  assert.equal(f.db.load('R1').step,'BASELINE');
  assert.equal(f.db.active('R1')?.status,'sent');
  assert.equal(f.db.evidence(ticket.id),undefined);
  assert.equal(f.attempts().length,0);
  assert.equal(f.db.complete('R1',ticket,{type:'baselinePassed'},3).step,'PATCH');
});
