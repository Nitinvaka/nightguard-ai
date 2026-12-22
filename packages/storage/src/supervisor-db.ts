import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// A separate database keeps the existing demo and remediation ledgers intact.
export function supervisorDatabase(path:string) {
  if (path !== ':memory:') mkdirSync(dirname(path),{recursive:true});
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    const owner = db.prepare('PRAGMA application_id').get()?.application_id;
    const empty = !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' LIMIT 1").get();
    if (!(version === 0 && owner === 0 && empty) && !(version === 1 && owner === 0x4e475350)) {
      throw Error('Unsupported supervisor schema');
    }
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, repo TEXT NOT NULL, version INTEGER NOT NULL,
        active INTEGER NOT NULL CHECK(active IN (0,1)), snapshot TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_run ON runs(repo) WHERE active=1;
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY, repo TEXT NOT NULL, baseline TEXT NOT NULL, issue TEXT NOT NULL,
        snapshot TEXT NOT NULL, UNIQUE(repo,baseline,issue)
      );
      CREATE TABLE IF NOT EXISTS run_tasks (
        run TEXT REFERENCES runs(id), task TEXT REFERENCES tasks(id), PRIMARY KEY(run,task)
      );
      CREATE TABLE IF NOT EXISTS attempts (
        task TEXT REFERENCES tasks(id), number INTEGER CHECK(number IN (1,2)),
        run TEXT NOT NULL REFERENCES runs(id), candidate TEXT, outcome TEXT NOT NULL,
        PRIMARY KEY(task,number)
      );
      CREATE TABLE IF NOT EXISTS assignments (
        id TEXT PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id), task TEXT REFERENCES tasks(id),
        version INTEGER NOT NULL, ticket TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','sent','done','cancelled')),
        UNIQUE(run,version)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_dispatch ON assignments(run) WHERE status IN ('pending','sent');
      CREATE TABLE IF NOT EXISTS evidence (
        assignment TEXT PRIMARY KEY REFERENCES assignments(id), result TEXT NOT NULL, recorded INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id), task TEXT REFERENCES tasks(id),
        assignment TEXT, recorded INTEGER NOT NULL, kind TEXT NOT NULL,
        prior TEXT, state TEXT NOT NULL, version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rehearsal_audit (
        task TEXT NOT NULL REFERENCES tasks(id), run TEXT NOT NULL REFERENCES runs(id),
        kind TEXT NOT NULL, recorded INTEGER NOT NULL, evidence TEXT NOT NULL,
        PRIMARY KEY(task,kind)
      );
      PRAGMA application_id=0x4e475350;
      PRAGMA user_version=1;
      COMMIT;`);
  } catch (error) {
    db.close();
    throw error;
  }
  function write<T>(operation:(connection:DatabaseSync)=>T):T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation(db);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {db,write,close:()=>db.close()};
}
