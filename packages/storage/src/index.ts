import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { FindingSchema, SummarySchema, type Finding } from '@nightguard/contracts';

export function demoPath() {
  return join(process.env.NIGHTGUARD_HOME || join(homedir(), '.nightguard'), 'demo.sqlite');
}

export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS tasks (
    repository TEXT NOT NULL, baseline TEXT NOT NULL, issue TEXT NOT NULL,
    decision TEXT NOT NULL CHECK(decision IN ('approve','defer')),
    PRIMARY KEY(repository, baseline, issue)
  )`);
  const insert = db.prepare('INSERT INTO tasks VALUES (?, ?, ?, ?) ON CONFLICT(repository, baseline, issue) DO NOTHING');
  return {
    record(repository: string, finding: Finding, decision: 'approve' | 'defer') {
      const {baseline, issueKey} = FindingSchema.parse(finding);
      return insert.run(repository, baseline, issueKey, decision).changes === 1;
    },
    close: () => db.close()
  };
}

export function readSummary(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return SummarySchema.parse(db.prepare(`SELECT
      count(*) FILTER (WHERE decision='approve') AS approved,
      count(*) FILTER (WHERE decision='defer') AS deferred FROM tasks`).get());
  } finally { db.close(); }
}
export { openAttempts } from './attempts.js';
export { supervisorDatabase } from './supervisor-db.js';
export {readDashboard,type DashboardConfig,type DashboardQuery} from './dashboard.js';
