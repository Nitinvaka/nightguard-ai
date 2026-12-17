import assert from 'node:assert/strict';
import test from 'node:test';
import { githubMain } from './github.js';

const sha = '0123456789abcdef'.repeat(2) + '01234567';
const main = {ref: 'refs/heads/main', object: {type: 'commit', sha}};

test('returns the main commit from GitHub without following redirects', async () => {
  const request: typeof fetch = async (input, options) => {
    assert.equal(String(input), 'https://api.github.com/repos/Nitinvaka/nightguard-ai/git/ref/heads/main');
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal instanceof AbortSignal);
    return Response.json(main);
  };
  assert.equal(await githubMain(request), sha);
});

for (const status of [404, 500]) {
  test('rejects HTTP ' + status, async () => {
    await assert.rejects(githubMain(async () => Response.json(main, {status})), new RegExp('HTTP ' + status));
  });
}

test('rejects malformed JSON', async () => {
  await assert.rejects(githubMain(async () => new Response('{')), SyntaxError);
});

test('rejects missing or unexpected refs and non-commit targets', async () => {
  for (const body of [null, {}, {...main, ref: 'refs/heads/dev'}, {ref: main.ref},
    {...main, object: {type: 'tag', sha}}]) {
    await assert.rejects(githubMain(async () => Response.json(body)), /ref|commit/);
  }
});

test('requires a 40-character lowercase hexadecimal commit SHA', async () => {
  for (const invalid of [undefined, null, [sha], sha.toUpperCase(), sha.slice(1), sha + '0', 'g'.repeat(40)]) {
    const body = {...main, object: {...main.object, sha: invalid}};
    await assert.rejects(githubMain(async () => Response.json(body)), /Invalid GitHub main revision/);
  }
});
