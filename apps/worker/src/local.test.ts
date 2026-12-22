import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitExecutable } from './git-executable.js';
import { importer, reviewedBlob } from './handoff.js';
import { localOnce, type LocalOptions } from './local.js';
import { openSupervisor } from './checkpoints.js';

function fixture(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'ng-local-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'repo');
  const home=join(dir,'state');
  mkdirSync(root);
  const git=(...args:string[])=>execFileSync(gitExecutable(),args,{cwd:root,encoding:'utf8'}).trim();
  git('init','-q','-b','main');
  git('config','user.name','NightGuard Test');
  git('config','user.email','test@example.invalid');
  git('config','commit.gpgsign','false');
  git('config','core.autocrlf','input');
  const source=fileURLToPath(new URL('../../../',import.meta.url));
  const files=['tsconfig.json','package.json','demo.ts','src/shipping.ts','src/order-import.ts',
    'tests/shipping.test.ts','tests/order-import.test.ts'].map(f=>'examples/maintenance-target/'+f);
  for (const file of ['tsconfig.base.json',...files]) {
    mkdirSync(dirname(join(root,file)),{recursive:true});
    copyFileSync(join(source,file),join(root,file));
  }
  const path=join(root,importer);
  writeFileSync(path,readFileSync(path,'utf8').replace('Number.parseInt','parseInt').replaceAll('\r\n','\n'));
  git('add','.');
  git('commit','-qm','fixture');
  const revision=git('rev-parse','HEAD');
  assert.equal(git('rev-parse','HEAD:'+importer),reviewedBlob);
  const options:LocalOptions={root,home,cli:process.execPath,
    request:async()=>{throw Error('Network prohibited in fixture');},
    fixture:{type:'scan',revision,findings:1,evidence:{analysisId:'fixture',gate:'OK',date:'fixture',
      issues:[{issueKey:'local-test',baseline:revision,file:importer,line:4,booleanConfirmed:false,rule:'typescript:S7773'}]}}};
  return {options,git,revision,path};
}

test('local repair rejects an extra edit, retries once, and independently validates a real Git worktree',async t=>{
  const {options,git,revision}=fixture(t);
  let calls=0;
  options.proposal=()=>++calls===1?'const quantity = Number.parseInt(raw, 10); extra();':'const quantity = Number.parseInt(raw, 10);';
  const report=await localOnce(options);
  assert.equal(calls,2,JSON.stringify(report));
  assert.equal(report.attempts,2);
  assert.equal(report.local,'ACCEPT');
  assert.equal(report.outcome,'UNVERIFIED');
  assert.equal(report.reason,'publication disabled');
  assert.equal(report.shift,'FINISHED');
  assert.deepEqual(report.dispatches,['PREFLIGHT','RECOVER','SCAN','SELECT','BASELINE','PATCH','RETRY','PATCH','LOCAL_CHECK']);
  assert.ok(report.patch?.type==='patched' && report.patch.branch);
  assert.equal(git('rev-parse',report.patch.branch+'^'),revision);
  assert.equal(git('diff','--name-only',revision,report.patch.sha),importer);
  assert.equal(git('status','--porcelain'),'');
  assert.equal(git('rev-parse','HEAD'),revision);
  assert.ok(report.validation?.type==='localPassed' && report.validation.checks?.passed);
  assert.ok(report.baseline?.type==='baselinePassed' && report.baseline.checks?.passed);
  assert.deepEqual(report.validation.checks.names,report.baseline.checks.names);
  const db=openSupervisor(join(options.home,'supervisor.sqlite'));
  try { assert.deepEqual(db.latestResult(report.run,'LOCAL_CHECK'),report.validation); }
  finally {db.close();}
  assert.equal((await localOnce(options)).outcome,'IDLE');
  assert.equal(calls,2,JSON.stringify(report));
});

test('dirty importer prevents a proposal and no task is reserved',async t=>{
  const {options,path}=fixture(t);
  writeFileSync(path,'// changed');
  options.proposal=()=>{throw Error('must not run');};
  const report=await localOnce(options);
  assert.equal(report.outcome,'IDLE');
  assert.equal(report.attempts,0);
});

test('missing Tirion configuration fails before reserving a patch',async t=>{
  const {options,revision}=fixture(t);
  await assert.rejects(localOnce({...options,cli:'tirion'}),/TIRION_CLI/);
  const db=openSupervisor(join(options.home,'supervisor.sqlite'));
  try {assert.equal(db.attempts(revision,'local-test','fixture/phase5').length,0);}
  finally {db.close();}
});
