const mainUrl = 'https://api.github.com/repos/Nitinvaka/nightguard-ai/git/ref/heads/main';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function githubMain(request: typeof fetch = fetch): Promise<string> {
  const response = await request(mainUrl, {
    redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Error('GitHub main returned HTTP ' + response.status);

  const data: unknown = await response.json();
  if (!isRecord(data) || data.ref !== 'refs/heads/main') throw Error('Unexpected GitHub ref');
  const target = data.object;
  if (!isRecord(target) || target.type !== 'commit') throw Error('GitHub main must point to a commit');
  const sha = target.sha;
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid GitHub main revision');
  return sha;
}
