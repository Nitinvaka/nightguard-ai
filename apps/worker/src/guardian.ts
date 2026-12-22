import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importer, reviewedBlob } from './handoff.js';
import { gitExecutable } from './git-executable.js';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const target = 'examples/maintenance-target';
const tests = ['order-import','shipping'];
const sha = /^[0-9a-f]{40}$/;
function gitAt(cwd:string,...args:string[]) {
  return execFileSync(gitExecutable(),['--no-replace-objects',...args],{
    cwd,encoding:'utf8',timeout:15000,windowsHide:true
  });
}

export function checkScope(baseline:string, parents:string, raw:string) {
  if (parents !== baseline) return 'Expected exactly one parent matching the recorded baseline';
  const fields = raw.split('\t');
  if (fields.length !== 2 || fields[1] !== importer) return 'Unauthorized or missing file change';
  const [oldMode,newMode,blob,newBlob,status] = fields[0]!.split(' ');
  if (oldMode !== ':100644' || newMode !== '100644' || blob !== reviewedBlob ||
      !sha.test(newBlob ?? '') || status !== 'M')
    return 'Unreviewed importer, file mode or change type';
  return null;
}

export function checkContents(before:string, after:string) {
  const lines = before.split('\n');
  if (lines[3] !== '  const quantity = parseInt(raw, 10);') return 'Unexpected source';
  lines[3] = '  const quantity = Number.parseInt(raw, 10);';
  if (after !== lines.join('\n')) return 'Changes beyond the approved S7773 substitution';
  return null;
}

export function inspectPatch(baseline:string,candidate:string,branch:string,repository=root) {
  const git = gitAt.bind(null,repository);
  if (!sha.test(baseline) || !sha.test(candidate)) throw Error('Invalid recorded revision');
  const current = git('rev-parse','HEAD').trim();
  const tip = git('rev-parse','--verify','refs/heads/'+branch).trim();
  const parents = git('show','-s','--format=%P',candidate).trim();
  const raw = git('diff-tree','--no-commit-id','--no-renames','--no-abbrev','-r',baseline,candidate).replace(/\r?\n$/,'');
  const reason = current !== baseline || tip !== candidate ? 'Baseline or candidate branch moved' :
    checkScope(baseline,parents,raw) ??
    checkContents(git('cat-file','blob',baseline+':'+importer),git('cat-file','blob',candidate+':'+importer));
  return {current,tip,parents,raw,reason};
}

export function parseTests(tap:string, status:number|null) {
  const names = Array.from(tap.matchAll(/^ok \d+ - (.+)$/gm), m => m[1]!)
    .sort((left, right) => left.localeCompare(right, 'en'));
  const count = Number(/^# tests (\d+)$/m.exec(tap)?.[1]);
  const passed = status === 0 && count > 0 && names.length === count &&
    ['fail','cancelled','skipped','todo'].every(k => tap.includes('# '+k+' 0\n'));
  return {passed,names,diagnostic:passed ? '' : tap.slice(-2500)};
}

// Materialize only the tracked target files, never the developer's working tree.
export function runChecks(commit:string,repository=root) {
  if (!sha.test(commit)) throw Error('Invalid check revision');
  const git = gitAt.bind(null,repository);
  const dir = mkdtempSync(join(tmpdir(),'ng-guardian-'));
  try {
    const files = ['tsconfig.base.json',...['package.json','tsconfig.json','demo.ts',
      ...tests.flatMap(t => ['src/'+t+'.ts','tests/'+t+'.test.ts'])].map(f=>target+'/'+f)];
    for (const file of files) {
      const path = join(dir,file);
      mkdirSync(dirname(path),{recursive:true});
      writeFileSync(path,git('cat-file','blob',commit+':'+file));
    }
    // Keep nested Node test runners independent and omit provider credentials and NODE_OPTIONS.
    const env:NodeJS.ProcessEnv = {};
    for (const key of ['SystemRoot','TEMP','TMP','TMPDIR','LANG','TZ']) {
      if (process.env[key]) env[key]=process.env[key];
    }
    const run = (args:string[]) => {
      const result = spawnSync(process.execPath,args,{cwd:dir,env,timeout:60000,encoding:'utf8',windowsHide:true});
      if (result.error) throw result.error;
      return {status:result.status,text:(result.stdout+result.stderr).replaceAll('\r\n','\n')};
    };
    const build = run([join(root,'node_modules/typescript/bin/tsc'),'-p',target,
      '--typeRoots',join(root,'node_modules/@types')]);
    if (build.status !== 0) return {compiled:false,passed:false,names:[],diagnostic:build.text.slice(-2500)};
    const suite = run(['--test','--test-reporter=tap','--test-concurrency=1',
      ...tests.map(t=>target+'/dist/tests/'+t+'.test.js')]);
    return {compiled:true,...parseTests(suite.text,suite.status)};
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

export function compareChecks(base:ReturnType<typeof runChecks>, patch:ReturnType<typeof runChecks>) {
  if (!base.passed) return 'UNVERIFIED';
  if (!patch.passed || JSON.stringify(base.names) !== JSON.stringify(patch.names)) return 'REJECT';
  return 'ACCEPT';
}

export function assessScan(candidate:string, revision:string, gate:string|null|undefined, unresolved:number) {
  if (revision !== candidate || !gate || gate === 'NONE') return 'UNVERIFIED';
  // The reviewed baseline had only S7773. Require zero open findings after the fix.
  return gate === 'OK' && unresolved === 0 ? 'ACCEPT' : 'REJECT';
}
