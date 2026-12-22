import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { gitExecutable } from './git-executable.js';
import { githubReader } from './preflight.js';

export function credential() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const result=spawnSync(gitExecutable(),['credential-manager','get'],{
    cwd:tmpdir(),windowsHide:true,timeout:15000,encoding:'utf8',
    input:'protocol=https\nhost=github.com\nusername=Nitinvaka\n\n',
    env:{...process.env,GCM_INTERACTIVE:'never',GIT_TERMINAL_PROMPT:'0',GCM_TRACE:'0'}
  });
  const secret=result.status===0 && result.stdout.match(/^password=([^\r\n]+)/m)?.[1];
  if (!secret) throw Error('GitHub credential unavailable. Run the read-only check in your signed-in Windows session.');
  return secret;
}

export async function authenticate(secret:string,request:typeof fetch=fetch) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(secret)) throw Error('Invalid GitHub credential');
  const response=await request('https://api.github.com/user',{method:'GET',redirect:'error',
    signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+secret}});
  if (!response.ok) throw Error('GitHub identity check failed with HTTP '+response.status);
  const user=await response.json();
  if (user?.login?.toLowerCase()!=='nitinvaka') throw Error('Unexpected GitHub account');
  const reader=githubReader(request,secret);
  const info=await reader.metadata();
  if (info.pushPermission!==true) throw Error('Repository push permission unconfirmed');
  return {reader,summary:{...info,login:user.login,main:await reader.api.main(),writesEnabled:false}};
}
