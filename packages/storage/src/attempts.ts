import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// A reservation survives interruption. Never silently retry an ambiguous run.
export function openAttempts(path: string) {
  mkdirSync(dirname(path), {recursive:true});
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS attempts (
    task TEXT NOT NULL, attempt INTEGER NOT NULL CHECK(attempt IN (1,2)),
    state TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(task, attempt)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_active ON attempts(state) WHERE state='running';`);
  db.exec(`CREATE TABLE IF NOT EXISTS validations (
    id INTEGER PRIMARY KEY, task TEXT NOT NULL, attempt INTEGER NOT NULL,
    candidate TEXT NOT NULL, verdict TEXT NOT NULL CHECK(verdict IN ('ACCEPT','REJECT','UNVERIFIED')),
    evidence TEXT NOT NULL, recorded TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(task,attempt) REFERENCES attempts(task,attempt)
  )`);
  return {
    candidate(sha?: string) {
      const rows = db.prepare(`SELECT task,attempt,detail FROM attempts
        WHERE state='candidate' AND (? IS NULL OR detail=?) LIMIT 2`).all(sha ?? null,sha ?? null);
      if (rows.length !== 1) throw Error('Specify one recorded candidate by full commit SHA');
      const row = rows[0]!;
      return {task:String(row.task),attempt:Number(row.attempt),candidate:String(row.detail)};
    },
    recordValidation(task:string, attempt:number, candidate:string, verdict:string, evidence:unknown) {
      const result = db.prepare(`INSERT INTO validations(task,attempt,candidate,verdict,evidence)
        SELECT task,attempt,detail,?,? FROM attempts
        WHERE task=? AND attempt=? AND state='candidate' AND detail=?`)
        .run(verdict, JSON.stringify(evidence), task, attempt, candidate);
      if (!result.changes) throw Error('Candidate record changed during validation');
      return Number(result.lastInsertRowid);
    },
    reserve(task: string) {
      const row = db.prepare(`INSERT OR IGNORE INTO attempts(task,attempt,state)
        SELECT ?,count(*)+1,'running' FROM attempts WHERE task=?
        HAVING count(*)<2 AND count(*)=count(CASE WHEN state='failed' THEN 1 END)
        RETURNING attempt`).get(task,task);
      if (!row) throw Error('Task already active, awaiting review, or out of attempts');
      return Number(row.attempt);
    },
    finish(task: string, attempt: number, state: 'failed'|'candidate'|'blocked', detail: string) {
      const result = db.prepare("UPDATE attempts SET state=?, detail=? WHERE task=? AND attempt=? AND state='running'")
        .run(state,detail,task,attempt);
      if (!result.changes) throw Error('Missing active attempt');
    },
    close: () => db.close()
  };
}
