import { githubMain } from './github.js';
import { inspectMain } from './sonar.js';
import { triageFinding } from './triage.js';
import { readImportEvidence } from './import-evidence.js';

try {
  const baseline = await githubMain();
  const snapshot = await inspectMain(baseline);
  if ((await githubMain()) !== baseline) throw Error('GitHub main changed during scan. Run Scout again.');
  const findings = [];
  for (const issue of snapshot.issues) {
    const evidence = readImportEvidence(issue.finding);
    findings.push({...issue, decision: await triageFinding(issue.finding, evidence)});
  }
  const { project, branch, analysis, metrics } = snapshot;
  console.log(JSON.stringify({source:'SonarQube Cloud', project, branch, analysis, metrics,
    unresolved:findings.length, findings}, null, 2));
} catch (error) {
  console.error('Scout stopped:', error instanceof Error ? error.message : 'Unknown failure');
  process.exitCode = 1;
}
