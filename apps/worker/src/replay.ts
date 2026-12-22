import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { gitExecutable } from './git-executable.js';
import { importer } from './handoff.js';
import type { LocalOptions } from './local.js';

// Reproduce the original public S7773 finding using its immutable pre-fix tree.
export function replayOptions(source:string,home:string,cli:string):LocalOptions {
  const revision='3fa9a0ccf4e7cde436d92b59feaa18d615bf5b72';
  mkdirSync(home,{recursive:true});
  const isolated=mkdtempSync(join(home,'replay-'));
  const root=join(isolated,'baseline');
  const git=(cwd:string,...args:string[])=>execFileSync(gitExecutable(),args,
    {cwd,encoding:'utf8',timeout:30000,windowsHide:true});
  git(isolated,'init','--quiet','-b','main',root);
  const pack=execFileSync(gitExecutable(),['--no-replace-objects','pack-objects','--stdout','--revs'],
    {cwd:source,input:revision+'\n',timeout:30000,maxBuffer:32*1024*1024,windowsHide:true});
  execFileSync(gitExecutable(),['index-pack','--stdin'],{cwd:root,input:pack,timeout:30000,windowsHide:true});
  git(root,'config','user.name','NightGuard Local Replay');
  git(root,'config','user.email','nightguard@example.invalid');
  git(root,'config','commit.gpgsign','false');
  git(root,'checkout','--quiet','--detach',revision);
  return {root,home:isolated,cli,fixture:{type:'scan',revision,findings:1,evidence:{
    analysisId:'7cb58734-6b31-45ea-bd9b-0e1e762509f6',date:'2026-12-19T06:52:57+0000',gate:'OK',
    issues:[{issueKey:'AaKNE35zdFLeNZfj89Se',rule:'typescript:S7773',file:importer,line:4,
      baseline:revision,booleanConfirmed:false}]
  }}};
}
