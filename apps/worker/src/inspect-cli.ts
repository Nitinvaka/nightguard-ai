import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectOnce } from './inspect.js';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const home = resolve(process.env.NIGHTGUARD_HOME || join(root,'..','.nightguard'));
try {
  console.log(JSON.stringify(await inspectOnce(join(home,'supervisor.sqlite')),null,2));
} catch (error) {
  console.error('Read-only inspection failed:',error instanceof Error ? error.message : 'Unknown error');
  process.exitCode=1;
}
