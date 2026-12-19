import test from 'node:test';
import assert from 'node:assert/strict';
import { assertApproved, checkedEdit } from './remediation.js';
import { importer } from './handoff.js';

const source = 'a\r\nb\r\nc\r\n  const quantity = parseInt(raw, 10);\r\n';
const answer = 'const quantity = Number.parseInt(raw, 10);';
test('only the callee changes, retaining indentation, arguments and CRLF', () => {
  assert.equal(checkedEdit(source,answer+'\n'),source.replace('parseInt','Number.parseInt'));
});
test('rejects extra statements, incorrect radix, empty output and changed input', () => {
  for (const value of ['',answer+'\nother();',answer.replace('10','16'),answer.replace(', 10','')]) {
    assert.throws(() => checkedEdit(source,value));
  }
  assert.throws(() => checkedEdit('extra\n'+source,answer));
});
test('deferred findings and unrelated approvals cannot start remediation', () => {
  const f = { issueKey:'test', baseline:'0'.repeat(40), rule:'typescript:S7773',
    file:importer,line:4,booleanConfirmed:false };
  assert.throws(() => assertApproved(f,'defer'));
  assert.throws(() => assertApproved({...f,rule:'typescript:S1126'},'approve'));
  assert.throws(() => assertApproved(f,'approve'));
});
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createCandidate } from './remediation.js';
import { gitExecutable } from './git-executable.js';

test('Git requires an absolute executable path and ignores PATH lookup names', () => {
  for (const name of ['', 'git', 'git.exe', './git', '../bin/git']) {
    assert.throws(() => gitExecutable(name), /absolute path/);
  }
  const absolute = join(tmpdir(),'Git Tools','git.exe');
  assert.equal(gitExecutable(absolute),absolute);
});

test('fixture candidate changes only the importer and leaves the original checkout intact', () => {
  const dir = mkdtempSync(join(tmpdir(),'nightguard-git-'));
  const root = join(dir,'repo');
  const work = join(dir,'candidate');
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync(gitExecutable(),args,{ cwd:root,encoding:'utf8' }).trim();
  try {
    git('init','-b','main');
    git('config','user.name','NightGuard Test');
    git('config','user.email','test@example.invalid');
    git('config','commit.gpgsign','false');
    mkdirSync(dirname(join(root,importer)),{recursive:true});
    writeFileSync(join(root,importer),source.replaceAll('\r\n','\n'));
    git('add','--',importer);
    git('commit','-m','fixture');
    const baseline = git('rev-parse','HEAD');
    const candidate = createCandidate(root,work,'fixture',baseline,answer);
    assert.equal(git('rev-parse','HEAD'),baseline);
    assert.equal(git('status','--porcelain'),'');
    assert.equal(git('diff','--name-only',baseline,candidate.commit),importer);
    assert.match(readFileSync(join(work,importer),'utf8'),/Number\.parseInt\(raw, 10\)/);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
