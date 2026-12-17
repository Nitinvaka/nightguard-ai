import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, readSummary } from './index.js';

test('reopening a database preserves a decision and ignores replays', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ng-test-'));
  const path = join(dir, 'test.sqlite');
  const f = {issueKey:'S1', baseline:'a'.repeat(40), rule:'test', file:'foo.ts', booleanConfirmed:true};
  try {
    const first = openStore(path);
    try { assert.equal(first.record('repo', f, 'approve'), true); }
    finally { first.close(); }
    const next = openStore(path);
    try {
      assert.equal(next.record('repo', f, 'defer'), false);
      assert.equal(next.record('repo', {...f, baseline:'b'.repeat(40)}, 'defer'), true);
    } finally { next.close(); }
    assert.deepEqual(readSummary(path), {approved:1, deferred:1});
  } finally { rmSync(dir, {recursive:true, force:true}); }
});
