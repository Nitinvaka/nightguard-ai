import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test,{type TestContext} from 'node:test';
import { openSupervisor } from './checkpoints.js';
import { rehearsal as pin } from './rehearsal.js';
import { recordRehearsal } from './rehearsal-audit.js';
import type { Result } from './supervisor.js';

const candidate='b'.repeat(40);
const proof={repo:pin.repo,pr:3,branch:pin.branch,base:pin.base,parent:pin.head,candidate,
  issue:pin.issue,analysisDate:'2026-12-22T03:28:07Z',revision:candidate,gate:'OK',open:0,
  status:'CLOSED',resolution:'FIXED',verdict:'ACCEPT',merged:false};
const entries:Parameters<typeof recordRehearsal>[2]=[
  {kind:'publication',evidence:{candidate}},{kind:'cloudVerified',evidence:{issue:pin.issue}},
  {kind:'guardianAccepted',evidence:{verdict:'ACCEPT'}}];

function fixture(t:TestContext){
  const dir=mkdtempSync(join(tmpdir(),'ng-audit-'));

  const path=join(dir,'test.sqlite');
  const store=openSupervisor(path);
  try {
    store.begin({run:'run',repository:'rehearsal/pr-3',deadline:100,drainAt:90,modelLimit:2,publish:false},1);
    const results:Result[]=[{type:'ready'},{type:'reconciled'},{type:'scan',revision:pin.head,findings:1},
      {type:'selected',issue:pin.issue},{type:'baselinePassed'},{type:'patched',parent:pin.head,sha:candidate},
      {type:'localPassed'}];
    for(const result of results)store.complete('run',store.claim('run',2)!,result,2);
    store.finish('run',3);
  } finally {store.close();}
  const db=new DatabaseSync(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  return {path,db};
}

test('rehearsal resolution and unmerged closure are idempotent and preserve the finished run',t=>{
  const {path,db}=fixture(t);
  const run=db.prepare('SELECT snapshot FROM runs').get();
  const closure={number:3,state:'closed',merged:false,head_sha:candidate,base_sha:pin.base};
  for(let i=0;i<2;i++){
    assert.equal(recordRehearsal(path,proof,entries).step,'RESOLVED');
    recordRehearsal(path,proof,[{kind:'closedUnmerged',evidence:closure}]);
  }
  assert.deepEqual(db.prepare('SELECT snapshot FROM runs').get(),run);
  assert.equal(db.prepare('SELECT count(*) n FROM rehearsal_audit').get()?.n,4);
  assert.equal(db.prepare('SELECT outcome FROM attempts').get()?.outcome,'RESOLVED');
  assert.throws(()=>recordRehearsal(path,proof,[{kind:'closedUnmerged',evidence:{...closure,merged:true}}]));
});
test('rehearsal rejects mismatched or unresolved evidence',t=>{
  const {path}=fixture(t);
  for(const invalid of [{revision:pin.head},{open:1},{resolution:'REMOVED'},{gate:'ERROR'},{merged:true},
    {candidate:pin.head,revision:pin.head}])assert.throws(()=>recordRehearsal(path,{...proof,...invalid},entries));
});
test('failure midway through evidence import rolls back events and resolution',t=>{
  const {path,db}=fixture(t);
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON rehearsal_audit WHEN NEW.kind='cloudVerified' BEGIN SELECT RAISE(ABORT,'failed'); END;");
  assert.throws(()=>recordRehearsal(path,proof,entries),/failed/);
  assert.equal(db.prepare('SELECT count(*) n FROM rehearsal_audit').get()?.n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM events WHERE kind='publication'").get()?.n,0);
  assert.equal(db.prepare('SELECT outcome FROM attempts').get()?.outcome,'UNVERIFIED');
});
