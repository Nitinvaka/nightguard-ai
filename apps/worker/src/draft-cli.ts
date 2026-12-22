import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { authenticate, credential } from './publisher-auth.js';
import { controlledDraft, loadPlan } from './live-draft.js';

async function main() {
  const [run,head,...extra]=process.argv.slice(2);
  if (!run || !head || extra.length || !process.stdin.isTTY || !process.stdout.isTTY)
    throw Error('Interactive approval required');
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const home=resolve(join(root,'..','.nightguard'));
  const plan=loadPlan(home,run,head);
  const secret=credential();
  const {reader,summary}=await authenticate(secret);
  if (summary.main!==plan.parent) throw Error('Baseline moved');
  console.log(JSON.stringify({repository:summary.repository,account:summary.login,base:'main',...plan},null,2));
  const input=createInterface({input:process.stdin,output:process.stdout});
  try {
    const expected='DRAFT '+head;
    const answer=await input.question('To push this new branch and open a public draft PR, type '+expected+'\n> ');
    if (answer!==expected) throw Error('Cancelled');
  } finally { input.close(); }
  const result=await controlledDraft(reader.api,loadPlan(home,run,head),root,home,secret);
  console.log(JSON.stringify(result));
  if (result.type!=='published') process.exitCode=2;
}
try { await main(); }
catch {
  console.error('Publication stopped. Check approval, live checkpoint, credentials and remote state before retrying.');
  process.exitCode=1;
}
