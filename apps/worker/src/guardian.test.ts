import test from 'node:test';
import assert from 'node:assert/strict';
import { assessScan, checkScope, checkContents, compareChecks, parseTests } from './guardian.js';
import { importer, reviewedBlob } from './handoff.js';

const base = 'a'.repeat(40);
const patch = 'b'.repeat(40);
const raw = ':100644 100644 '+reviewedBlob+' '+patch+' M\t'+importer;
test('requires one parent matching the baseline', () => {
  assert.equal(checkScope(base,base,raw),null);
  for (const parents of ['',patch,base+' '+patch]) assert.ok(checkScope(base,parents,raw));
});
test('rejects extra files, wrong target, mode changes, deletion and stale blobs', () => {
  for (const change of [raw+'\n'+raw,raw.replace(importer,'package.json'),raw+' ',
    raw.replace('100644','100755'),raw.replace(' M',' D'),raw.replace(reviewedBlob,patch)]) {
    assert.ok(checkScope(base,base,change));
  }
});
test('rejects additional edits even inside the authorized file', () => {
  const source = '\n\n\n  const quantity = parseInt(raw, 10);\n';
  const fixed = source.replace('parseInt','Number.parseInt');
  assert.equal(checkContents(source,fixed),null);
  for (const value of [source,fixed+'other();',fixed.replace('10','8')]) assert.ok(checkContents(source,value));
});
const tap = 'ok 1 - order\n# tests 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
test('Guardian compares test names in English alphabetical order regardless of run order', () => {
  const summary = tap.slice(tap.indexOf('# tests')).replace('tests 1','tests 2');
  for (const output of ['ok 1 - Zebra\nok 2 - apple\n','ok 1 - apple\nok 2 - Zebra\n']) {
    assert.deepEqual(parseTests(output+summary,0).names,['apple','Zebra']);
  }
});
test('missing, skipped, failed or incomplete tests cannot pass', () => {
  assert.ok(parseTests(tap,0).passed);
  for (const value of ['',tap.replace('skipped 0','skipped 1'),tap.replace('tests 1','tests 2')])
    assert.equal(parseTests(value,0).passed,false);
  assert.equal(parseTests(tap,1).passed,false);
});
test('distinguishes baseline failures from candidate regressions', () => {
  const ok = {compiled:true,...parseTests(tap,0)};
  const bad = {...ok,passed:false};
  assert.equal(compareChecks(ok,ok),'ACCEPT');
  assert.equal(compareChecks(bad,bad),'UNVERIFIED');
  assert.equal(compareChecks(ok,bad),'REJECT');
  assert.equal(compareChecks(ok,{...ok,names:['different']}),'REJECT');
});
test('requires candidate analysis, passing gate and no unresolved findings', () => {
  assert.equal(assessScan(patch,base,'OK',0),'UNVERIFIED');
  assert.equal(assessScan(patch,patch,null,0),'UNVERIFIED');
  assert.equal(assessScan(patch,patch,'ERROR',0),'REJECT');
  assert.equal(assessScan(patch,patch,'OK',1),'REJECT');
  assert.equal(assessScan(patch,patch,'OK',0),'ACCEPT');
});
