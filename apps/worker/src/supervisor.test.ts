import test from 'node:test';
import assert from 'node:assert/strict';
import { assignment, nextTask, receive, recover, resumeTask, shift, start, tick,
  type Result, type Snapshot } from './supervisor.js';

const config = {run:'R1',repository:'NightGuard',deadline:7200000,drainAt:5400000,modelLimit:4,publish:true};
const base = 'a'.repeat(40), candidate = 'b'.repeat(40), merge = 'c'.repeat(40);
const deliver = (s:Snapshot,r:Result,now=0) => receive(s,assignment(s,now)!,r,now);
const scan = deliver(deliver(start(config),{type:'ready'}),{type:'reconciled'});
const select = deliver(scan,{type:'scan',revision:base,findings:1});
const baseline = deliver(select,{type:'selected',issue:'S1'});
const patch = deliver(baseline,{type:'baselinePassed'});
const proposal = {type:'patched',parent:base,sha:candidate} as const;
const local = deliver(patch,proposal);
const publish = deliver(local,{type:'localPassed'});
const published = {type:'published',pr:1,head:candidate,base} as const;
const cloud = deliver(publish,published);
const analysis = {type:'analysis',revision:candidate,gate:'OK',newIssues:0,originalFixed:true} as const;
const review = deliver(cloud,analysis);
const merged = {type:'merged',head:candidate,sha:merge} as const;
const verify = deliver(review,merged);
const proof = {type:'mainScan',revision:merge,issue:'S1',fixed:true,gate:'OK'} as const;

test('one task flows through independent checks and observed human merge',()=>{
  assert.deepEqual([scan,select,baseline,patch,local,publish,cloud,review,verify,deliver(verify,proof)]
    .map(s=>s.step),['SCAN','SELECT','BASELINE','PATCH','LOCAL_CHECK','PUBLISH',
      'CLOUD_CHECK','READY_FOR_REVIEW','VERIFY_MAIN','RESOLVED']);
  assert.equal(assignment(review,0)?.actor,'Observer');
  assert.equal(deliver(review,{type:'closed'}).step,'CLOSED_UNMERGED');
  assert.equal(deliver(review,{...merged,head:base}).step,'PAUSED');
  assert.equal(deliver(verify,{...proof,fixed:false}).step,'UNVERIFIED');
  assert.equal(deliver(verify,{...proof,revision:base}).step,'WAIT');
  assert.equal(deliver(verify,{...proof,issue:'other'}).step,'WAIT');
});

test('clean scan idles without dispatch or model cost and polls after 15 minutes',()=>{
  const idle = deliver(scan,{type:'scan',revision:base,findings:0});
  assert.equal(shift(idle,0),'IDLE');
  assert.equal(idle.calls,0);
  assert.equal(assignment(idle,0),undefined);
  assert.equal(tick(idle,899999),idle);
  assert.equal(tick(idle,900000).step,'SCAN');
  assert.equal(deliver(select,{type:'defer'}).step,'IDLE');
  assert.equal(deliver(scan,{type:'unavailable'}).step,'WAIT');
});

test('preflight blockers and broken baseline prevent patching',()=>{
  assert.throws(()=>start({...config,modelLimit:0}));
  assert.equal(deliver(start(config),{type:'blocked',reason:'lock'}).step,'BLOCKED');
  assert.equal(deliver(baseline,{type:'baselineFailed'}).step,'DEFERRED');
  assert.equal(deliver(baseline,{type:'baselineFailed'}).calls,0);
  assert.equal(deliver(local,{type:'scopeViolation'}).step,'REJECTED');
  assert.equal(deliver(local,{type:'mainMoved'}).step,'SUPERSEDED');
  assert.equal(deliver({...local,publish:false},{type:'localPassed'}).step,'UNVERIFIED');
});

test('two total attempts survive a serialized restart and repeated scan',()=>{
  const retry = deliver(local,{type:'regression'});
  assert.equal(retry.step,'RETRY');
  const second = deliver(JSON.parse(JSON.stringify(retry)),{type:'retryApproved'});
  assert.equal(second.attempt,2);
  assert.equal(second.calls,2);
  assert.equal(second.baseline,base);
  assert.equal(second.candidate,undefined);
  assert.equal(deliver(second,proposal).step,'PAUSED');
  const local2 = deliver(second,{...proposal,sha:'d'.repeat(40)});
  assert.equal(receive(local2,assignment(local,0)!,{type:'localPassed'},0),local2);
  const rejected = deliver(local2,{type:'regression'});
  assert.equal(rejected.step,'REJECTED');
  assert.equal(assignment(rejected,0),undefined);
  const again = deliver(nextTask(rejected,0),{type:'scan',revision:base,findings:1});
  assert.equal(deliver(again,{type:'selected',issue:'S1'}),again);
  const other = deliver(again,{type:'selected',issue:'S2'});
  assert.equal(other.attempt,0);
  assert.equal(other.calls,2);
});

test('invalid proposal permits one retry, subject to the shift budget',()=>{
  const retry = deliver(patch,{type:'invalidProposal'});
  assert.equal(deliver({...retry,modelLimit:1},{type:'retryApproved'}).step,'UNVERIFIED');
  const second = deliver(retry,{type:'retryApproved'});
  assert.equal(deliver(second,{type:'invalidProposal'}).step,'REJECTED');
  assert.equal(deliver(cloud,{type:'regression'}).step,'RETRY');
});

test('unexpected events, duplicate deliveries and forged tickets do not advance state',()=>{
  const ticket = assignment(patch,0)!;
  assert.equal(receive(local,ticket,proposal,0),local);
  assert.equal(deliver(local,merged),local);
  for (const changes of [{actor:'Guardian' as const},{id:'other'},{attempt:2},{baseline:merge},{issue:'S2'}])
    assert.equal(receive(patch,{...ticket,...changes},proposal,0),patch);
  assert.equal(nextTask(local,0),local);
  assert.equal(deliver(patch,{...proposal,parent:merge}).step,'PAUSED');
  assert.equal(deliver(publish,{...published,head:merge}).step,'PAUSED');
});

test('read failures back off and keep the same candidate and patch count',()=>{
  let s = cloud, now = 0;
  for (const minutes of [1,2,4,30]) {
    const waiting = deliver(s,{type:'unavailable'},now);
    assert.equal(waiting.step,'WAIT');
    assert.equal(nextTask(waiting,now),waiting);
    now += minutes*60000;
    assert.equal(waiting.wakeAt,now);
    s = tick(waiting,now);
    assert.equal(s.step,'CLOUD_CHECK');
    assert.equal(s.candidate,candidate);
    assert.equal(s.attempt,1);
  }
  assert.equal(deliver(s,{type:'unavailable',retryAfterMs:9000},now).wakeAt,now+9000);
  assert.equal(deliver(s,{type:'authDenied'},now).step,'PAUSED');
});

test('cloud checks require original issue evidence and a matching revision',()=>{
  assert.equal(deliver(cloud,{...analysis,originalFixed:false}).step,'UNVERIFIED');
  assert.equal(deliver(cloud,{...analysis,revision:base}).step,'WAIT');
  assert.equal(deliver(cloud,{...analysis,gate:'ERROR'}).step,'PAUSED');
  assert.equal(deliver(cloud,{...analysis,newIssues:1}).step,'PAUSED');
});

test('after interruption adopt the exact reconciled commit or PR once, pause unknown effects',()=>{
  for (const [s,result,expected] of [[patch,proposal,local],[publish,published,cloud]] as const) {
    const saved = JSON.parse(JSON.stringify(s));
    const ticket = assignment(s,0)!;
    assert.deepEqual(recover(saved,1,'completed',{ticket,result}),expected);
    assert.equal(recover(saved,1,'unknown').step,'PAUSED');
    assert.equal(recover(saved,1,'unstarted'),saved);
    assert.equal(deliver(s,{type:'unavailable'}).step,'PAUSED');
  }
  assert.equal(recover(cloud,1,'unknown'),cloud);
});

test('drain blocks new attempts, allows checks, and deadline parks incomplete work',()=>{
  assert.equal(shift(local,config.drainAt),'DRAIN');
  assert.equal(tick(baseline,config.drainAt).step,'UNVERIFIED');
  assert.equal(tick(scan,config.drainAt).step,'FINISHED');
  assert.equal(deliver(cloud,analysis,config.drainAt).step,'READY_FOR_REVIEW');
  const parked = receive(cloud,assignment(cloud,0)!,analysis,config.deadline);
  assert.equal(parked.step,'UNVERIFIED');
  assert.equal(parked.resume,'CLOUD_CHECK');
  assert.equal(assignment(parked,config.deadline),undefined);
  assert.equal(tick(patch,1,true).reason,'stopped');
});

test('a later shift resumes verification without another patch or stale approval',()=>{
  const run = deliver(start({...config,run:'R2'}),{type:'ready'});
  const saved = tick(cloud,config.deadline);
  const restored = resumeTask(run,JSON.parse(JSON.stringify(saved)),1);
  assert.equal(restored.step,'CLOUD_CHECK');
  assert.equal(restored.attempt,1);
  assert.equal(restored.calls,0);
  assert.equal(restored.candidate,candidate);
  assert.equal(receive(restored,assignment(cloud,0)!,analysis,1),restored);
  assert.equal(deliver(restored,merged,1).step,'VERIFY_MAIN');
  assert.equal(resumeTask(run,tick(patch,config.deadline),1),run);
  assert.equal(resumeTask(run,tick(publish,config.deadline),1),run);
});
