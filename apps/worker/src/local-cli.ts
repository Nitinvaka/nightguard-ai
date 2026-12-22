import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localOnce } from './local.js';
import { replayOptions } from './replay.js';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const home=resolve(process.env.NIGHTGUARD_HOME || join(root,'..','.nightguard'));
const cli=process.env.TIRION_CLI ?? '';
try {
  const mode=process.argv[2] ?? 'main';
  if (!['main','replay'].includes(mode) || process.argv.length>3) throw Error('Expected main or replay');
  const options=mode==='replay'?replayOptions(root,home,cli):{root,home,cli};
  console.error('Local evidence directory',options.home);
  const report=await localOnce(options);
  console.log(JSON.stringify(report,null,2));
  if (report.outcome!=='IDLE' && report.local!=='ACCEPT') process.exitCode=2;
} catch(error) {
  console.error('Local run stopped',error instanceof Error ? error.message.split('\n')[0] : 'Unknown failure');
  process.exitCode=1;
}
