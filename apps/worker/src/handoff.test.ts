import assert from 'node:assert/strict';
import test from 'node:test';
import { scout, strategist } from './handoff.js';
import { triageFinding } from './triage.js';

const finding = {
  issueKey: 'issue-1',
  file: 'examples/maintenance-target/src/check-flag.ts',
  rule: 'typescript:S1126',
  baseline: '0123456789abcdef0123456789abcdef01234567',
  booleanConfirmed: true
};

test('scout parses valid findings and rejects invalid input', () => {
  assert.deepEqual(scout(finding), finding);
  assert.throws(() => scout({ ...finding, baseline: 'invalid' }));
  assert.throws(() => scout({ ...finding, booleanConfirmed: 'true' }));
  assert.throws(() => scout({ ...finding, extra: true }));
});

test('S1126 requires a confirmed boolean', () => {
  assert.equal(strategist(scout(finding)), 'approve');
  assert.equal(strategist({ ...finding, booleanConfirmed: false }), 'defer');
  assert.equal(strategist({ ...finding, rule: 'typescript:S1127' }), 'defer');
});

const quantity = { ...finding, rule: 'typescript:S7773', booleanConfirmed: false,
  file: 'examples/maintenance-target/src/order-import.ts', line: 4 };
const reviewed = { revision: finding.baseline, clean: true,
  blob: '10412599da17d75c84f1814c41be8f03b83d6654' };

test('Omega approves the reviewed S7773 call only with local evidence', async () => {
  assert.equal(await triageFinding(quantity, reviewed), 'approve');
  assert.equal(await triageFinding(quantity), 'defer');
});

test('S7773 defers stale, dirty or unreviewed source', () => {
  for (const change of [{ clean: false }, { revision: 'a'.repeat(40) }, { blob: 'b'.repeat(40) }]) {
    assert.equal(strategist(quantity, { ...reviewed, ...change }), 'defer');
  }
});

test('S7773 evidence cannot authorize another location or rule', () => {
  for (const change of [{ line: undefined }, { line: 5 }, { file: finding.file },
    { file: '../order-import.ts' }, { rule: 'typescript:S1126' }, { rule: 'javascript:S7773' }]) {
    assert.equal(strategist({ ...quantity, ...change }, reviewed), 'defer');
  }
  assert.throws(() => scout({ ...quantity, line: 0 }));
});

test('strategist defers files outside the target or without a simple .ts filename', () => {
  const root = 'examples/maintenance-target/src/';
  for (const file of [
    'other/check.ts',
    `/${root}check.ts`,
    `${root}nested/check.ts`,
    `${root}../check.ts`,
    `${root}..\\check.ts`,
    `${root}./check.ts`,
    `${root}.ts`,
    `${root}check.tsx`,
    `${root}check.js`
  ]) {
    assert.equal(strategist({ ...finding, file }), 'defer', file);
  }
});
