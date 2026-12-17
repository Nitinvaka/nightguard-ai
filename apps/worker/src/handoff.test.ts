import assert from 'node:assert/strict';
import test from 'node:test';
import { scout, strategist } from './handoff.js';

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

test('strategist approves only confirmed S1126 findings', () => {
  assert.equal(strategist(scout(finding)), 'approve');
  assert.equal(strategist({ ...finding, booleanConfirmed: false }), 'defer');
  assert.equal(strategist({ ...finding, rule: 'typescript:S1127' }), 'defer');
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
