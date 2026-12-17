import { execFileSync } from 'node:child_process';
import { inspectMain } from './sonar.js';
import { triageFinding } from './triage.js';

function githubMain() {
  const sha = execFileSync('git', ['ls-remote', '--exit-code',
    'https://github.com/Nitinvaka/nightguard-ai.git', 'refs/heads/main'], {
    encoding:'utf8', timeout:20000, env:{...process.env, GIT_TERMINAL_PROMPT:'0'}
  }).split(/\s/)[0];
  if (!sha || !/^[a-f0-9]{40}$/.test(sha)) throw Error('Missing GitHub main revision');
  return sha;
}

try {
  const baseline = githubMain();
  const snapshot = await inspectMain(baseline);
  if (githubMain() !== baseline) throw Error('GitHub main changed during scan. Run Scout again.');
  const findings = [];
  for (const issue of snapshot.issues) {
    findings.push({...issue, decision: await triageFinding(issue.finding)});
  }
  const { project, branch, analysis, metrics } = snapshot;
  console.log(JSON.stringify({source:'SonarQube Cloud', project, branch, analysis, metrics,
    unresolved:findings.length, findings}, null, 2));
} catch (error) {
  console.error('Scout stopped:', error instanceof Error ? error.message : 'Unknown failure');
  process.exitCode = 1;
}
