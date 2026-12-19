import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectPull } from './pull-analysis.js';

function check(mode:string) {
  let calls = 0;
  const repo = 'Nitinvaka/nightguard-ai';
  return inspectPull('1','fix','base','candidate',async input=>{
    const url = new URL(String(input));
    if (url.hostname === 'api.github.com') return Response.json({
      state:'open',head:{repo:{full_name:repo},ref:'fix',sha:'candidate'},
      base:{ref:'main',sha:mode==='moved'?'other':'base'}
    });
    if (url.pathname.endsWith('/list')) return Response.json({pullRequests:[{
      key:'1',branch:'fix',base:'main',url:'https://github.com/'+repo+'/pull/1',
      analysisDate:mode==='changed'?String(++calls):'today',
      commit:{sha:mode==='stale'?'old':'candidate'},status:{qualityGateStatus:'OK'}
    }]});
    assert.equal(url.searchParams.get('pullRequest'),'1');
    assert.equal(url.searchParams.get('resolved'),'false');
    return Response.json({paging:{pageIndex:1,pageSize:100,total:mode==='partial'?1:0},issues:[]});
  });
}
test('Guardian reads the exact GitHub and SonarQube PR pair',async()=>{
  const result = await check('ok');
  assert.equal(result.analysis.revision,'candidate');
  assert.equal(result.metrics.alert_status,'OK');
  assert.deepEqual(result.issues,[]);
});
for (const mode of ['moved','changed','stale','partial']) {
  test('Guardian blocks '+mode+' PR evidence',async()=>{await assert.rejects(check(mode));});
}
