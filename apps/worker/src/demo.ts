import { createOmega, defineWorkflow, toolStep } from '@future-agi/omega-core/framework';
import { demoPath, openStore, readSummary } from '@nightguard/storage';
import { scout, strategist } from './handoff.js';

// Keep both steps pure. Persist only after the workflow completes.
const triage = defineWorkflow({
  name: 'NightGuard offline triage',
  steps: [
    toolStep('scout', {
      name: 'validate_finding',
      description: 'Validate the supplied offline finding',
      inputSchema: { type: 'object' },
      execute: async input => scout(input.finding)
    }),
    toolStep('strategist', {
      name: 'evaluate_scope',
      description: 'Apply the maintenance policy to the Scout result',
      inputSchema: { type: 'object' },
      execute: async input => ({ decision: strategist(scout(input.content)) })
    })
  ]
});

const app = createOmega();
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
    const result = await app.runWorkflow(triage, { finding });
    const output = result.output;
    if (result.status !== 'succeeded' || !output || typeof output !== 'object' ||
        !('decision' in output) || (output.decision !== 'approve' && output.decision !== 'defer')) {
      throw new Error('Unexpected Omega result for ' + finding.issueKey + ': ' + result.status);
    }
    const added = db.record('offline-fixture', finding, output.decision);
    console.log(finding.issueKey, result.status, output.decision, added ? 'saved' : 'already recorded');
  }
} finally { db.close(); }
console.log('Offline triage only:', readSummary(demoPath()));
