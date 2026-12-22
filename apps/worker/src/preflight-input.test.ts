import assert from 'node:assert/strict';
import test from 'node:test';
import { readReport } from './preflight-input.js';

async function* input(...chunks:Buffer[]) {
  yield* chunks;
}

test('repository check takes no input and report mode rejects file arguments',async()=>{
  async function* unexpected():AsyncGenerator<Buffer> { throw Error('Unexpected input read'); }
  assert.equal(await readReport([],unexpected()),undefined);
  for (const args of [['report.json'],['--stdin','extra'],['--file']]) {
    await assert.rejects(readReport(args,unexpected()),/Expected no arguments/);
  }
});

test('report mode accepts a UTF-8 BOM split across pipe chunks',async()=>{
  const report={run:'trial',source:'live main',attempts:0,outcome:'IDLE'};
  const bytes=Buffer.from('\uFEFF'+JSON.stringify(report));
  assert.deepEqual(await readReport(['--stdin'],input(bytes.subarray(0,2),bytes.subarray(2))),report);
});

test('report mode rejects malformed, unrelated and oversized input',async()=>{
  await assert.rejects(readReport(['--stdin'],input(Buffer.from('{'))),SyntaxError);
  await assert.rejects(readReport(['--stdin'],input(Buffer.from('{}'))),/Invalid Supervisor report/);
  await assert.rejects(readReport(['--stdin'],input(Buffer.alloc(1024*1024),Buffer.alloc(1))),/exceeds/);
});
