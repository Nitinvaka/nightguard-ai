import { GithubPull, IssuePage, PullAnalysisList } from '@nightguard/contracts';

const repo = 'Nitinvaka/nightguard-ai';
const sonar = 'https://sonarcloud.io/api/';
const project = 'Nitinvaka_nightguard-ai';

export async function readPullEvidence(pr:string, branch:string, baseline:string, candidate:string,
  request:typeof fetch = fetch) {
  if (!/^[1-9][0-9]*$/.test(pr)) throw Error('Invalid pull request number');
  async function read(url:string) {
    const response = await request(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if (!response.ok) throw Error(new URL(url).pathname+' HTTP '+response.status);
    return response.json();
  }
  async function snapshot() {
    const {head,base} = GithubPull.parse(await read('https://api.github.com/repos/'+repo+'/pulls/'+pr));
    if (head.repo.full_name !== repo || head.ref !== branch || head.sha !== candidate ||
        base.sha !== baseline) throw Error('GitHub pull request does not match the recorded task');
    const list = PullAnalysisList.parse(await read(sonar+'project_pull_requests/list?project='+project));
    const entry = list.pullRequests.find(item=>item.key === pr);
    if (!entry?.analysisDate || entry.commit?.sha !== candidate || entry.branch !== branch ||
        entry.base !== 'main' || entry.url !== 'https://github.com/'+repo+'/pull/'+pr ||
        !entry.status?.qualityGateStatus) throw Error('Missing or stale pull request analysis');
    return {pullRequest:pr,revision:entry.commit.sha,date:entry.analysisDate,gate:entry.status.qualityGateStatus};
  }
  const analysis = await snapshot();
  const page = IssuePage.parse(await read(sonar+'issues/search?componentKeys='+project+
    '&pullRequest='+pr+'&resolved=false&ps=100'));
  if (page.paging.pageIndex !== 1 || page.paging.total !== page.issues.length)
    throw Error('Incomplete PR issue list');
  const final = await snapshot();
  if (final.date !== analysis.date || final.gate !== analysis.gate) throw Error('PR scan changed during validation');
  return {analysis,page};
}

export async function inspectPull(pr:string, branch:string, baseline:string, candidate:string,
  request:typeof fetch = fetch) {
  const {analysis,page}=await readPullEvidence(pr,branch,baseline,candidate,request);
  return {analysis,metrics:{alert_status:analysis.gate},
    issues:page.issues.map(issue=>({finding:{issueKey:issue.key}}))};
}
