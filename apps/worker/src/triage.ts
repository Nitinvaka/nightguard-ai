import { createOmega, defineWorkflow, toolStep } from '@future-agi/omega-core/framework';
import { TriageInput, type Finding, type ImportEvidence } from '@nightguard/contracts';
import { strategist } from './handoff.js';

// Keep both steps pure. Persist only after the workflow completes.
const triage = defineWorkflow({
  name: 'NightGuard finding triage',
  steps: [
    toolStep('scout', {
      name: 'validate_finding',
      description: 'Validate the supplied finding',
      inputSchema: { type: 'object' },
      execute: async input => TriageInput.parse(input.payload)
    }),
    toolStep('strategist', {
      name: 'evaluate_scope',
      description: 'Apply the maintenance policy to the Scout result',
      inputSchema: { type: 'object' },
      execute: async input => {
        const { finding, evidence } = TriageInput.parse(input.content);
        return { decision: strategist(finding, evidence ?? undefined) };
      }
    })
  ]
});

const app = createOmega();
export async function triageFinding(finding: Finding, evidence?: ImportEvidence) {
  const result = await app.runWorkflow(triage, { payload: { finding, evidence: evidence ?? null } });
  const output = result.output;
  if (result.status !== 'succeeded' || !output || typeof output !== 'object' ||
      !('decision' in output) || (output.decision !== 'approve' && output.decision !== 'defer')) {
    throw new Error('Unexpected Omega result for ' + finding.issueKey + ': ' + result.status);
  }
  return output.decision;
}
