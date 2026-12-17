import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectMain } from './sonar.js';
import { triageFinding } from './triage.js';

const sha = 'a'.repeat(40);
const project = 'Nitinvaka_nightguard-ai';
function mock(mode = 'normal'): typeof fetch {
  let scans = 0;
  return async input => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://sonarcloud.io');
    assert.equal(url.searchParams.get('branch'),'main');
    if (mode === 'limit') return new Response(null,{status:429});
    if (url.pathname.endsWith('project_analyses/search')) {
      scans++;
      return Response.json({analyses:[{key:mode==='changed'?String(scans):'id',revision:sha,date:'2026-12-17'}]});
    }
    if (url.pathname.endsWith('measures/component')) {
      return Response.json({component:{key:project, measures:[{metric:'alert_status',value:'OK'}]}});
    }
    assert.equal(url.searchParams.get('resolved'),'false');
    const page = Number(url.searchParams.get('p'));
    const total = mode==='empty' ? 0 : 2;
    const issue = {
      key: mode==='duplicate'?'same':'S'+page, rule:'typescript:S1126',
      component:project+':examples/maintenance-target/src/flag.ts', severity:'MINOR', message:'Check condition'
    };
    return Response.json({paging:{pageIndex:page,pageSize:1,total},
      issues: total && mode!=='partial' ? [issue] : []});
  };
}

test('Scout collects both pages and Omega defers unproven boolean types', async () => {
  const {issues,metrics} = await inspectMain(sha,mock());
  assert.deepEqual(issues.map(x=>x.finding.issueKey), ['S1','S2']);
  assert.equal(issues[0]?.finding.file,'examples/maintenance-target/src/flag.ts');
  assert.equal(metrics.coverage,null);
  assert.equal(await triageFinding(issues[0]!.finding),'defer');
});

test('an empty project is a valid snapshot', async () => {
  assert.equal((await inspectMain(sha,mock('empty'))).issues.length,0);
});
test('stale analysis blocks handoff', async () => {
  await assert.rejects(inspectMain('b'.repeat(40),mock()),/does not match/);
});
for (const [mode,pattern] of [['changed',/Analysis changed/],['limit',/429/],
  ['duplicate',/Duplicate/],['partial',/Incomplete/]] as const) {
  test('rejects ' + mode + ' response', async () => {
    await assert.rejects(inspectMain(sha,mock(mode)), pattern);
  });
}
