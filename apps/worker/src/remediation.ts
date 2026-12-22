import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding } from '@nightguard/contracts';
import { importer, strategist } from './handoff.js';
import { readImportEvidence } from './import-evidence.js';
import { gitExecutable } from './git-executable.js';

const before = 'const quantity = parseInt(raw, 10);';
const after = 'const quantity = Number.parseInt(raw, 10);';

export function propose(cli: string, cwd: string) {
  return execFileSync(cli, [
    '--access','manual','--deny-tool','*','--no-subagents','--no-memory-auto-save',
    '--max-model-requests','1','--timeout','90','--prompt',
    'Resolve TypeScript S7773 using Number.parseInt. Preserve both arguments. Return ONLY the replacement line with semicolon, no markdown or explanation. Source: ' + before
  ], { cwd, encoding:'utf8', timeout:105000, maxBuffer:65536, windowsHide:true,
    stdio:['ignore','pipe','inherit'] });
}

export function checkedEdit(source: string, answer: string) {
  if (answer.trim() !== after) throw Error('Unexpected Tirion replacement');
  const lines = source.split('\n');
  if (lines[3]?.trim() !== before) throw Error('Unexpected importer line');
  lines[3] = lines[3].replace(before, answer.trim());
  return lines.join('\n');
}

export function assertApproved(finding: Finding, decision: string) {
  if (decision !== 'approve' || finding.rule !== 'typescript:S7773' ||
      strategist(finding, readImportEvidence(finding)) !== 'approve') {
    throw Error('Missing approval or stale source');
  }
}

function git(cwd: string, ...args: string[]) {
  return execFileSync(gitExecutable(), args, {cwd, encoding:'utf8', timeout:30000, windowsHide:true});
}

export function createCandidate(root: string, work: string, branch: string, baseline: string, answer: string) {
  const source = git(root,'cat-file','blob',baseline + ':' + importer);
  const expected = checkedEdit(source, answer);
  git(root,'worktree','add','-b',branch,work,baseline);
  const file = join(work,importer);
  const original = readFileSync(file,'utf8');
  if (original.replaceAll('\r\n','\n') !== source) throw Error('Unexpected worktree contents');
  writeFileSync(file,checkedEdit(original,answer));
  git(work,'add','--',importer);
  git(work,'diff','--cached','--check');
  if (git(work,'diff','--cached','--name-only').trim() !== importer ||
      git(work,'cat-file','blob',':'+importer) !== expected) throw Error('Invalid staged patch');
  git(work,'commit','-m','Use Number.parseInt for decimal order quantities','--',importer);
  const commit = git(work,'rev-parse','HEAD').trim();
  if (git(work,'rev-parse','HEAD^').trim() !== baseline ||
      git(work,'diff','--name-only',baseline,commit).trim() !== importer ||
      git(work,'cat-file','blob',commit+':'+importer) !== expected ||
      git(work,'status','--porcelain').trim()) throw Error('Candidate verification failed');
  return {branch, commit, baseline, work, diff:git(work,'diff',baseline,commit,'--',importer)};
}
