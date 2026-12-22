import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { githubReader, preflight } from './preflight.js';

try {
  const path=process.argv[2];
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const report=path?JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')):undefined;
  const result=await preflight(githubReader(fetch,process.env.GITHUB_TOKEN),root,report);
  console.log(JSON.stringify(result,null,2));
  if (result.status==='BLOCKED') process.exitCode=2;
} catch(error) {
  console.error('Preflight stopped',error instanceof SyntaxError?'Invalid JSON':String(error));
  process.exitCode=1;
}
