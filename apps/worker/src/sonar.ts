import { AnalysisResponse, IssuePage, MeasureResponse } from '@nightguard/contracts';
import { scout } from './handoff.js';

const project = 'Nitinvaka_nightguard-ai';
const metricKeys = ['alert_status', 'ncloc', 'bugs', 'code_smells', 'vulnerabilities',
  'security_hotspots', 'coverage', 'duplicated_lines_density'];

export async function inspectMain(baseline: string, request: typeof fetch = fetch) {
  return inspectBranch('main',baseline,request);
}

export async function inspectBranch(branch: string, baseline: string, request: typeof fetch = fetch) {
  async function read(endpoint: string, params: Record<string,string>) {
    const url = new URL(endpoint, 'https://sonarcloud.io/api/');
    url.search = new URLSearchParams({branch, ...params}).toString();
    const response = await request(url, {signal: AbortSignal.timeout(15000), redirect:'error'});
    if (!response.ok) throw Error(endpoint + ' returned HTTP ' + response.status);
    return response.json();
  }

  async function latest() {
    const raw = await read('project_analyses/search', {project, ps:'1'});
    const analysis = AnalysisResponse.parse(raw).analyses[0]!;
    if (analysis.revision !== baseline) throw Error('Scan revision ' + analysis.revision +
      ' does not match GitHub ' + branch + ' ' + baseline + '. Wait for a matching analysis.');
    return analysis;
  }

  const analysis = await latest();
  const raw = await read('measures/component', {component:project, metricKeys:metricKeys.join(',')});
  const {component} = MeasureResponse.parse(raw);
  if (component.key !== project) throw Error('Unexpected SonarQube project');
  const metrics = Object.fromEntries(metricKeys.map(key => [
    key, component.measures.find(m => m.metric === key)?.value ?? null
  ]));

  const issues: Array<{finding: ReturnType<typeof scout>, message:string, severity:string, line:number|null}> = [];
  const keys = new Set<string>();
  let total: number | undefined;
  for (let page = 1; ; page++) {
    const result = IssuePage.parse(await read('issues/search', {
      componentKeys: project, resolved:'false', p:String(page), ps:'100'
    }));
    const {paging} = result;
    total ??= paging.total;
    if (total > 10000 || paging.total !== total || paging.pageIndex !== page ||
        result.issues.length !== Math.min(paging.pageSize, total - issues.length)) {
      throw Error('Incomplete or changing issue list. Restart Scout.');
    }
    for (const issue of result.issues) {
      if (keys.has(issue.key)) throw Error('Duplicate issue across pages');
      keys.add(issue.key);
      const prefix = project + ':';
      if (!issue.component.startsWith(prefix) && issue.component !== project) {
        throw Error('Unexpected issue project');
      }
      const file = issue.component === project ? '<project>' : issue.component.slice(prefix.length);
      // A rule match alone cannot prove the TypeScript expression is boolean.
      const finding = scout({issueKey:issue.key, file, baseline, rule:issue.rule,
        line:issue.line, booleanConfirmed:false});
      issues.push({finding, message:issue.message, severity:issue.severity, line:issue.line ?? null});
    }
    if (issues.length === total) break;
  }
  if ((await latest()).key !== analysis.key) throw Error('Analysis changed during scan');
  return {project, branch, analysis, metrics, issues};
}
