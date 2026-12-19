import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { openAttempts } from '@nightguard/storage';
import { assessScan, compareChecks, inspectPatch, runChecks } from './guardian.js';
import { inspectBranch } from './sonar.js';
import { inspectPull } from './pull-analysis.js';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const home = resolve(process.env.NIGHTGUARD_HOME || join(root,'..','.nightguard'));
const store = openAttempts(join(home,'remediation.sqlite'));

async function validate(record:ReturnType<typeof store.candidate>) {
  const {task,attempt,candidate} = record;
  const key:unknown = JSON.parse(task);
  if (!Array.isArray(key) || key.length !== 3 || key[0] !== 'Nitinvaka/nightguard-ai' ||
      typeof key[1] !== 'string' || typeof key[2] !== 'string') throw Error('Unknown task');
  const [,baseline,issue] = key;
  const id = createHash('sha256').update(task).digest('hex').slice(0,16);
  const branch = 'nightguard/s7773-'+id+'-'+attempt;
  const scope = inspectPatch(baseline,candidate,branch);
  const info = {baseline,candidate,issue,attempt,branch,scope};
  if (scope.reason) return {...info,local:'REJECT',verdict:'REJECT',reason:scope.reason};
  const checks = {baseline:runChecks(baseline),candidate:runChecks(candidate)};
  const local = compareChecks(checks.baseline,checks.candidate);
  const evidence = {...info,checks,local};
  if (local !== 'ACCEPT') return {...evidence,verdict:local,
    reason:local === 'REJECT' ? 'Candidate build or test regression' : 'Baseline checks did not pass'};
  try {
    const pr = process.argv[3];
    const {analysis,metrics,issues} = pr ? await inspectPull(pr,branch,baseline,candidate)
      : await inspectBranch(branch,candidate);
    const gate = metrics.alert_status;
    const verdict = assessScan(candidate,analysis.revision,gate,issues.length);
    const sonar = {analysis,gate,open:issues.map(i=>i.finding.issueKey)};
    const finalScope = inspectPatch(baseline,candidate,branch);
    if (finalScope.reason) return {...evidence,sonar,verdict:'REJECT',reason:finalScope.reason};
    return {...evidence,sonar,verdict,reason:verdict === 'ACCEPT' ? 'Ready for human review' :
      'Requires a passing quality gate and zero unresolved findings'};
  } catch (error) {
    return {...evidence,verdict:'UNVERIFIED',reason:'Candidate analysis unavailable: '+String(error)};
  }
}

try {
  const record = store.candidate(process.argv[2]);
  const report = await validate(record).catch(error => ({
    candidate:record.candidate,verdict:'UNVERIFIED',reason:String(error)
  }));
  const evidence = {...report,checkedAt:new Date().toISOString(),node:process.version};
  const validationId = store.recordValidation(record.task,record.attempt,record.candidate,report.verdict,evidence);
  console.log(JSON.stringify({validationId,...evidence},null,2));
  process.exitCode = report.verdict === 'ACCEPT' ? 0 : report.verdict === 'REJECT' ? 1 : 2;
} finally {
  store.close();
}
