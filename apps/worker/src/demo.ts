import { demoPath, openStore, readSummary } from '@nightguard/storage';
import { triageFinding } from './triage.js';

const db = openStore(demoPath());
try {
  for (const booleanConfirmed of [true, false]) {
    const finding = {
      issueKey: booleanConfirmed ? 'DEMO-1' : 'DEMO-2',
      baseline: 'a'.repeat(40),
      rule: 'typescript:S1126',
      file: 'examples/maintenance-target/src/flag.ts',
      booleanConfirmed
    };
    const decision = await triageFinding(finding);
    const added = db.record('offline-fixture', finding, decision);
    console.log(finding.issueKey, decision, added ? 'saved' : 'already recorded');
  }
} finally { db.close(); }
console.log('Offline triage only:', readSummary(demoPath()));
