import { createOmega, defineWorkflow, toolStep } from '@future-agi/omega-core/framework';
import type { Finding } from '@nightguard/contracts';
import { scout, strategist } from './handoff.js';

// Keep both steps pure. Persist only after the workflow completes.
const triage = defineWorkflow({
  name: 'NightGuard finding triage',
  steps: [
    toolStep('scout', {
      name: 'validate_finding',
      description: 'Validate the supplied finding',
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
export async function triageFinding(finding: Finding) {
  const result = await app.runWorkflow(triage, { finding });
  const output = result.output;
  if (result.status !== 'succeeded' || !output || typeof output !== 'object' ||
      !('decision' in output) || (output.decision !== 'approve' && output.decision !== 'defer')) {
    throw new Error('Unexpected Omega result for ' + finding.issueKey + ': ' + result.status);
  }
  return output.decision;
}
