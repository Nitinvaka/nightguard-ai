import { supervisorDatabase } from '@nightguard/storage';
import { rehearsal } from './rehearsal.js';
import type { Snapshot } from './supervisor.js';

type Proof = {
  repo:string; pr:number; branch:string; base:string; parent:string; candidate:string;
  issue:string; analysisDate:string; revision:string; gate:string; open:number;
  status:string; resolution:string; verdict:string; merged:boolean;
};
type Entry = {kind:'publication'|'cloudVerified'|'guardianAccepted'|'closedUnmerged'; evidence:unknown};
const id=JSON.stringify(['rehearsal/pr-3',rehearsal.head,rehearsal.issue]);

// Import externally verified observations without dispatching work or rewriting a finished shift.
export function recordRehearsal(path:string,proof:Proof,entries:Entry[],now=Date.now()) {
  if (proof.repo!==rehearsal.repo || proof.pr!==3 || proof.branch!==rehearsal.branch ||
      proof.parent!==rehearsal.head || proof.base!==rehearsal.base || proof.issue!==rehearsal.issue ||
      !Number.isFinite(Date.parse(proof.analysisDate)) || proof.revision!==proof.candidate ||
      proof.gate!=='OK' || proof.open!==0 || proof.status!=='CLOSED' || proof.resolution!=='FIXED' ||
      proof.verdict!=='ACCEPT' || proof.merged!==false) throw Error('Invalid rehearsal proof');
  const closing=entries.length===1 && entries[0]?.kind==='closedUnmerged';
  if (closing) {
    const pr=entries[0]?.evidence as {state:string;merged:boolean;head_sha:string;base_sha:string;number:number};
    if (pr?.state!=='closed' || pr.merged!==false || pr.number!==3 ||
        pr.head_sha!==proof.candidate || pr.base_sha!==proof.base) throw Error('Invalid closure evidence');
  }
  if (!closing && entries.map(e=>e.kind).join()!=='publication,cloudVerified,guardianAccepted')
    throw Error('Incomplete resolution evidence');
  const store=supervisorDatabase(path);
  try {
    return store.write(db=>{
      const row=db.prepare('SELECT snapshot FROM tasks WHERE id=?').get(id);
      if (!row) throw Error('Missing rehearsal task');
      const s:Snapshot=JSON.parse(String(row.snapshot));
      if (s.repository!=='rehearsal/pr-3' || s.publish || s.candidate!==proof.candidate ||
          s.issue!==proof.issue || s.baseline!==proof.parent ||
          !db.prepare('SELECT 1 FROM runs WHERE id=? AND active=0').get(s.run))
        throw Error('Checkpoint mismatch');
      const saved=db.prepare('SELECT evidence FROM rehearsal_audit WHERE task=? AND kind=?');
      const records=entries.map(({kind,evidence})=>({kind,json:JSON.stringify({proof,evidence})}));
      if (s.step==='RESOLVED' && records.every(r=>saved.get(id,r.kind)?.evidence===r.json)) return s;
      if (closing ? s.step!=='RESOLVED' || s.pr!==3 :
          s.step!=='UNVERIFIED' || s.resume!=='PUBLISH' || s.reason!=='publication disabled')
        throw Error('Unexpected rehearsal state');
      if (closing) {
        const prior=saved.get(id,'guardianAccepted');
        if (!prior || JSON.stringify(JSON.parse(String(prior.evidence)).proof)!==JSON.stringify(proof))
          throw Error('Resolution evidence mismatch');
      }
      const next:Snapshot=closing?s:{...s,step:'RESOLVED',pr:3,version:s.version+1,resume:undefined,
        reason:'Rehearsal fix verified on PR #3 without merge'};
      for (const {kind,json} of records) {
        db.prepare('INSERT INTO rehearsal_audit(task,run,kind,recorded,evidence) VALUES(?,?,?,?,?)')
          .run(id,s.run,kind,now,json);
        const resolved=kind==='guardianAccepted';
        db.prepare('INSERT INTO events(run,task,recorded,kind,prior,state,version) VALUES(?,?,?,?,?,?,?)')
          .run(s.run,id,now,kind,s.step,resolved?next.step:s.step,resolved?next.version:s.version);
      }
      if (!closing) {
        const updated=db.prepare("UPDATE attempts SET outcome='RESOLVED' WHERE task=? AND run=? AND number=? AND candidate=? AND outcome='UNVERIFIED'")
          .run(id,s.run,s.attempt,s.candidate);
        if (updated.changes!==1) throw Error('Attempt mismatch');
        db.prepare('UPDATE tasks SET snapshot=? WHERE id=?').run(JSON.stringify(next),id);
      }
      return next;
    });
  } finally {store.close();}
}
