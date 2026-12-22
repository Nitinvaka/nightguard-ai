import test from 'node:test';
import assert from 'node:assert/strict';
import { rehearsal,scanRehearsal } from './rehearsal.js';
import { localOnce } from './local.js';

function fixture(){
  const {head,base,branch,repo,issue}=rehearsal;
  const pull={state:'open',draft:true,number:3,head:{sha:String(head),ref:branch,repo:{full_name:repo}},
    base:{sha:String(base),ref:'main',repo:{full_name:repo}}};
  const analysis={key:'3',branch,base:'main',url:'https://github.com/'+repo+'/pull/3',
    analysisDate:'2026-12-22T03:19:45+0000',commit:{sha:head},status:{qualityGateStatus:'ERROR'}};
  const finding={key:issue,rule:'typescript:S7773',line:4,message:'Prefer Number.parseInt',severity:'MINOR',
    component:'Nitinvaka_nightguard-ai:examples/maintenance-target/src/order-import.ts'};
  const request:typeof fetch=async(url,options)=>{
    assert.equal(options?.method??'GET','GET');
    const path=new URL(String(url));
    if(path.pathname.endsWith('/pulls/3')) return Response.json(pull);
    if(path.pathname.endsWith('/project_pull_requests/list')) return Response.json({pullRequests:[analysis]});
    assert.equal(path.searchParams.get('pullRequest'),'3');
    return Response.json({paging:{pageIndex:1,pageSize:100,total:1},issues:[finding]});
  };
  return {request,pull,analysis,finding};
}

test('PR rehearsal records the real issue identity and head revision',async()=>{
  const scan=await scanRehearsal(fixture().request);
  assert.equal(scan.evidence?.issues[0]?.issueKey,rehearsal.issue);
  assert.equal(scan.revision,rehearsal.head);
});
test('PR rehearsal rejects a changed head, base, draft status or Sonar revision',async()=>{
  for (const mutate of [
    (f:ReturnType<typeof fixture>)=>{f.pull.head.sha='0'.repeat(40);},
    (f:ReturnType<typeof fixture>)=>{f.pull.base.sha='1'.repeat(40);},
    (f:ReturnType<typeof fixture>)=>{f.pull.draft=false;},
    (f:ReturnType<typeof fixture>)=>{Object.assign(f.analysis.commit,{sha:'2'.repeat(40)});},
    (f:ReturnType<typeof fixture>)=>{Object.assign(f.finding,{key:'another'});},
    (f:ReturnType<typeof fixture>)=>{f.finding.line=5;}
  ]) {
    const f=fixture();
    mutate(f);
    await assert.rejects(scanRehearsal(f.request));
  }
});
test('PR mode rejects injected proposals before opening a checkpoint',async()=>{
  await assert.rejects(localOnce({root:'',home:'',cli:'',rehearsalPR3:true,proposal:()=>''}),/live adapters/);
});
