import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { openAttempts } from '@nightguard/storage';
import { githubMain } from './github.js';
import { inspectMain } from './sonar.js';
import { importer } from './handoff.js';
import { readImportEvidence } from './import-evidence.js';
import { triageFinding } from './triage.js';
import { assertApproved, checkedEdit, createCandidate, propose } from './remediation.js';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const home = resolve(process.env.NIGHTGUARD_HOME || join(root,'..','.nightguard'));
async function run() {
  const baseline = await githubMain();
  const {issues} = await inspectMain(baseline);
  const matches = issues.filter(({finding:f}) =>
    f.rule === 'typescript:S7773' && f.file === importer && f.line === 4);
  if (matches.length !== 1) throw Error('Expected one live S7773 finding at the reviewed location');
  const {finding} = matches[0]!;
  const decision = await triageFinding(finding,readImportEvidence(finding));
  assertApproved(finding,decision);
  if (await githubMain() !== baseline) throw Error('GitHub main moved');
  const task = JSON.stringify(['Nitinvaka/nightguard-ai',baseline,finding.issueKey]);
  const id = createHash('sha256').update(task).digest('hex').slice(0,16);
  const store = openAttempts(join(home,'remediation.sqlite'));
  try {
    const attempt = store.reserve(task);
    const name = 's7773-' + id + '-' + attempt;
    const work = join(home,name);
    const branch = 'nightguard/' + name;
    let writing = false;
    try {
      const answer = propose(process.env.TIRION_CLI || 'tirion',home);
      checkedEdit(readFileSync(join(root,importer),'utf8'),answer);
      if (await githubMain() !== baseline) throw Error('GitHub main moved');
      assertApproved(finding,decision);
      writing = true;
      const candidate = createCandidate(root,work,branch,baseline,answer);
      store.finish(task,attempt,'candidate',candidate.commit);
      console.log(JSON.stringify({finding,attempt,decision,...candidate},null,2));
    } catch (error) {
      store.finish(task,attempt,writing ? 'blocked' : 'failed',branch);
      console.error('Attempt ' + attempt + ' of 2 stopped at ' + branch);
      throw error;
    }
  } finally { store.close(); }
}
run().catch(error => {
  console.error('Remediation stopped:',String(error.message).split('\n')[0]);
  process.exitCode = 1;
});
