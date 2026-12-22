import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitExecutable } from './git-executable.js';
import { localOnce } from './local.js';
import { rehearsal } from './rehearsal.js';
import { authenticate,credential } from './publisher-auth.js';
import { rehearsalPreflight } from './rehearsal-preflight.js';

const workspace=fileURLToPath(new URL('../../../../',import.meta.url));
const root=resolve(workspace,'work/step10-target');
const home=resolve(workspace,'work/step10-pr3-auth');
const git=(...args:string[])=>execFileSync(gitExecutable(),['--no-replace-objects',...args],
  {cwd:root,encoding:'utf8',windowsHide:true}).trim();
function save(name:string,data:unknown) {
  writeFileSync(resolve(workspace,'outputs/Phase6-PR3-'+name+'.json'),JSON.stringify(data,null,2),{flag:'wx'});
}
if (git('remote') || git('status','--porcelain') || git('rev-parse','HEAD')!==rehearsal.head ||
    git('rev-parse','HEAD^')!==rehearsal.base) throw Error('Expected clean isolated PR #3 checkout');
const secret=credential();
delete process.env.GITHUB_TOKEN;
delete process.env.GH_TOKEN;
const {reader,summary}=await authenticate(secret);
if (summary.main!==rehearsal.base) throw Error('Rehearsal main moved');
const request:typeof fetch=async(input,init)=>{
  const url=new URL(String(input));
  if (url.origin==='https://sonarcloud.io') return fetch(url,{...init,redirect:'error',method:'GET'});
  if (url.origin!=='https://api.github.com' || url.pathname!=='/repos/Nitinvaka/nightguard-ai/pulls/3')
    throw Error('Unexpected rehearsal URL');
  return fetch(url,{...init,redirect:'error',method:'GET',headers:{Authorization:'Bearer '+secret}});
};
const report=await localOnce({root,home,cli:resolve(workspace,'work/tirion-cli/tirion.exe'),request,rehearsalPR3:true});
save('Guardian',report);
console.log(report.run,report.dispatches,report.local,report.reason);
if (report.patch?.type!=='patched' || report.local!=='ACCEPT' ||
    git('rev-parse',report.patch.sha+'^{tree}')!==git('rev-parse',rehearsal.base+'^{tree}'))
  throw Error('Rehearsal candidate not verified');

const result=await rehearsalPreflight(reader,root,report,request);
save('Preflight',result);
console.log(result);
