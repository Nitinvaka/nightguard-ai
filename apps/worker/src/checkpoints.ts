import { supervisorDatabase } from '@nightguard/storage';
import { assignment, nextTask, receive, recover, resumeTask, start, tick,
  type Config, type Result, type Snapshot, type Ticket } from './supervisor.js';

function taskId(s:Snapshot) {
  return s.issue ? JSON.stringify([s.repository,s.baseline,s.issue]) : null;
}

function external(step:string) {
  return step === 'PATCH' || step === 'PUBLISH';
}

// The executor supplies time and verified results. No network or process calls inside writes.
export function openSupervisor(path:string) {
  const {db,write,close} = supervisorDatabase(path);
  function load(run:string):Snapshot {
    const row = db.prepare('SELECT snapshot FROM runs WHERE id=?').get(run);
    if (!row) throw Error('Unknown run');
    return JSON.parse(String(row.snapshot));
  }
  function active(run:string) {
    const row = db.prepare("SELECT ticket,status FROM assignments WHERE run=? AND status IN ('pending','sent')").get(run);
    return row && {ticket:JSON.parse(String(row.ticket)) as Ticket,status:String(row.status)};
  }
  function log(s:Snapshot,now:number,kind:string,prior:string|null,id?:string,task=taskId(s)) {
    db.prepare('INSERT INTO events(run,task,assignment,recorded,kind,prior,state,version) VALUES(?,?,?,?,?,?,?,?)')
      .run(s.run,task,id ?? null,now,kind,prior,s.step,s.version);
  }

  function save(prev:Snapshot|null,s:Snapshot,now:number,kind:string,result?:Result) {
    if (prev === s) return s;
    const task = taskId(s);
    const open = s.step === 'FINISHED' || s.step === 'BLOCKED' ? 0 : 1;
    const outgoing = prev && active(prev.run);
    if (prev) {
      const updated = db.prepare('UPDATE runs SET version=?,active=?,snapshot=? WHERE id=? AND version=? AND active=1')
        .run(s.version,open,JSON.stringify(s),s.run,prev.version);
      if (!updated.changes) throw Error('Inactive or stale run');
    } else {
      db.prepare('INSERT INTO runs VALUES(?,?,?,?,?)').run(s.run,s.repository,s.version,open,JSON.stringify(s));
    }
    if (outgoing) {
      const id = outgoing.ticket.id;
      db.prepare('UPDATE assignments SET status=? WHERE id=?').run(result ? 'done':'cancelled',id);
      if (result) db.prepare('INSERT INTO evidence VALUES(?,?,?)').run(id,JSON.stringify(result),now);
    }
    if (task) {
      if (prev?.step === 'SELECT') {
        db.prepare('INSERT INTO tasks VALUES(?,?,?,?,?)').run(task,s.repository,s.baseline!,s.issue!,JSON.stringify(s));
      } else if (!db.prepare('UPDATE tasks SET snapshot=? WHERE id=?').run(JSON.stringify(s),task).changes) {
        throw Error('Unknown task');
      }
      db.prepare('INSERT OR IGNORE INTO run_tasks VALUES(?,?)').run(s.run,task);
      if (s.step === 'PATCH') {
        db.prepare("INSERT INTO attempts(task,number,run,outcome) VALUES(?,?,?,'reserved')").run(task,s.attempt,s.run);
      } else if (s.attempt) {
        db.prepare('UPDATE attempts SET candidate=coalesce(candidate,?), outcome=? WHERE task=? AND number=?')
          .run(s.candidate ?? null,s.step,task,s.attempt);
      }
    }
    const ticket = assignment(s,now);
    if (ticket) db.prepare("INSERT INTO assignments VALUES(?,?,?,?,?,'pending')")
      .run(ticket.id,s.run,task,s.version,JSON.stringify(ticket));
    log(s,now,kind,prev?.step ?? null,outgoing?.ticket.id,task ?? (prev && taskId(prev)));
    return s;
  }

  function clock(s:Snapshot,now:number,stop=false) {
    const next = tick(s,now,stop);
    if (next === s) return s;
    if (external(s.step) && active(s.run)?.status === 'sent') {
      // An outstanding write must be reconciled before another shift can take over.
      return save(s,{...next,step:'PAUSED',reason:'reconcile external effect'},now,'interrupted');
    }
    return save(s,next,now,stop ? 'stop':'clock');
  }

  function deliver(run:string,ticket:Ticket,result:Result,now:number,reconciled=false) {
    const s = clock(load(run),now);
    const job = active(run);
    if (job?.status !== 'sent' || job.ticket.id !== ticket.id) {
      log(s,now,'ignored',s.step,ticket.id);
      return s;
    }
    const safe = result.type === 'blocked' ? {type:'blocked' as const,reason:'preflight failed'} : result;
    const next = receive(s,ticket,safe,now);
    if (next === s) {
      log(s,now,'ignored',s.step,ticket.id);
      return s;
    }
    return save(s,next,now,reconciled ? 'recovered':safe.type,safe);
  }

  return {
    close, load, active,
    // A single-pass host can finish atomically without scheduling another scan.
    finish(run:string,now:number) {
      return write(()=>{
        const s = load(run);
        if (s.step === 'FINISHED') return s;
        const released = nextTask(s,now);
        if (released === s && s.step !== 'IDLE') throw Error('Run still has unfinished work');
        if (s.step === 'READY_FOR_REVIEW') throw Error('Transfer the review watch before finishing');
        return save(s,{...released,step:'FINISHED',version:s.version+1,reason:s.step},now,'finish');
      });
    },
    task(repository:string,baseline:string,issue:string):Snapshot|undefined {
      const row = db.prepare('SELECT snapshot FROM tasks WHERE id=?')
        .get(JSON.stringify([repository,baseline,issue]));
      return row && JSON.parse(String(row.snapshot));
    },
    begin(config:Config,now:number) {
      return write(()=>{
        const claimed = db.prepare('SELECT id FROM tasks WHERE repo=?').all(config.repository).map(r=>String(r.id));
        const s = start({...config,claimed});
        return save(null,tick(s,now),now,'begin');
      });
    },
    claim(run:string,now:number,expectedId?:string) {
      return write(()=>{
        const s = clock(load(run),now);
        const job = active(run);
        if (job?.status !== 'pending' || (expectedId !== undefined && expectedId !== job.ticket.id)) return;
        if (s.step === 'PATCH' && now >= s.drainAt) {
          save(s,tick(s,now,true),now,'drain');
          return;
        }
        db.prepare("UPDATE assignments SET status='sent' WHERE id=?").run(job.ticket.id);
        log(s,now,'dispatch',s.step,job.ticket.id);
        return job.ticket;
      });
    },
    complete(run:string,ticket:Ticket,result:Result,now:number) {
      return write(()=>deliver(run,ticket,result,now));
    },
    // Only after confirming the original worker has exited. Never resend an unknown write.
    reconcile(run:string,ticket:Ticket,now:number,result?:Result) {
      return write(()=>{
        if (result) return deliver(run,ticket,result,now,true);
        const s = clock(load(run),now);
        const job = active(run);
        if (job?.status !== 'sent' || job.ticket.id !== ticket.id) return s;
        const next = recover(s,now,'unknown');
        if (next !== s) return save(s,next,now,'ambiguous');
        // A read can be repeated. Give it a new version so old callbacks cannot win.
        return save(s,{...s,version:s.version+1},now,'repeat-read');
      });
    },
    advance(run:string,now:number,stop=false) {
      return write(()=>clock(load(run),now,stop));
    },
    release(run:string,now:number) {
      return write(()=>{
        const s = clock(load(run),now);
        return save(s,nextTask(s,now),now,'release');
      });
    },
    resume(run:string,baseline:string,issue:string,now:number) {
      return write(()=>{
        const s = clock(load(run),now);
        const id = JSON.stringify([s.repository,baseline,issue]);
        const row = db.prepare('SELECT snapshot FROM tasks WHERE id=?').get(id);
        if (!row) throw Error('Unknown task');
        return save(s,resumeTask(s,JSON.parse(String(row.snapshot)),now),now,'resume');
      });
    },
    events(run:string) {
      return db.prepare('SELECT * FROM events WHERE run=? ORDER BY seq').all(run);
    },
    latestResult(run:string,step:Ticket['step']):Result|undefined {
      const row = db.prepare(`SELECT e.result FROM evidence e JOIN assignments a ON a.id=e.assignment
        WHERE a.run=? AND json_extract(a.ticket,'$.step')=? ORDER BY a.version DESC LIMIT 1`).get(run,step);
      return row && JSON.parse(String(row.result));
    },
    attempts(baseline:string,issue:string,repo:string) {
      return db.prepare('SELECT * FROM attempts WHERE task=? ORDER BY number').all(JSON.stringify([repo,baseline,issue]));
    },
    evidence(id:string) {
      const row = db.prepare('SELECT result FROM evidence WHERE assignment=?').get(id);
      return row && JSON.parse(String(row.result)) as Result;
    }
  };
}
