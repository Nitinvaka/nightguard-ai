import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAttempts } from './attempts.js';

test('restart preserves reservations, sequential execution and two attempts per task', () => {
  const dir = mkdtempSync(join(tmpdir(),'ng-attempts-'));
  const path = join(dir,'test.sqlite');
  let db = openAttempts(path);
  try {
    assert.equal(db.reserve('a'),1);
    db.close();
    db = openAttempts(path);
    assert.throws(() => db.reserve('b'));
    db.finish('a',1,'failed','bad output');
    assert.equal(db.reserve('a'),2);
    db.finish('a',2,'failed','timeout');
    assert.throws(() => db.reserve('a'));
    assert.equal(db.reserve('b'),1);
    db.finish('b',1,'candidate','commit');
    assert.deepEqual(db.candidate('commit'),{task:'b',attempt:1,candidate:'commit'});
    assert.throws(() => db.candidate('unknown'));
    assert.throws(() => db.recordValidation('b',1,'other','ACCEPT',{}));
    assert.equal(db.recordValidation('b',1,'commit','UNVERIFIED',{}),1);
    db.close();
    db = openAttempts(path);
    assert.equal(db.recordValidation('b',1,'commit','ACCEPT',{}),2);
    assert.throws(() => db.reserve('b'));
    db.reserve('c');
    db.finish('c',1,'blocked','review required');
    assert.throws(() => db.reserve('c'));
  } finally {
    db.close();
    unlinkSync(path);
    rmdirSync(dir);
  }
});
