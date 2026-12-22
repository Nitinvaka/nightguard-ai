import test from 'node:test';
import assert from 'node:assert/strict';
import { githubReader, preflight } from './preflight.js';

const repo={full_name:'Nitinvaka/nightguard-ai',default_branch:'main',archived:false,disabled:false};
const base='a'.repeat(40);
const head='b'.repeat(40);
const branch='nightguard/local-test-1';
const main={ref:'refs/heads/main',object:{type:'commit',sha:base}};
const pull={head:{ref:branch,sha:head,repo},base:{ref:'main',repo},number:1,draft:false,
  state:'closed',merged_at:'2026-01-01'};

test('public preflight only reads the pinned repo and never exposes writes',async()=>{
  const reader=githubReader(async(url,init)=>{
    assert.equal(init?.method,'GET');
    assert.equal(init?.redirect,'error');
    assert.equal(new URL(String(url)).origin,'https://api.github.com');
    assert.equal(new Headers(init.headers).has('Authorization'),false);
    return Response.json(String(url).endsWith('/main')?main:repo);
  });
  assert.equal('createRef' in reader.api,false);
  assert.equal('createDraft' in reader.api,false);
  const result=await preflight(reader,'.');
  assert.equal(result.status,'NO_CANDIDATE');
  assert.equal(result.writesEnabled,false);
  assert.equal(result.pushPermission,null);
});

test('merged PRs are found across pages and head filter includes owner',async()=>{
  const reader=githubReader(async url=>{
    const query=new URL(String(url)).searchParams;
    assert.equal(query.get('state'),'all');
    assert.equal(query.get('head'),'Nitinvaka:'+branch);
    return Response.json(query.get('page')==='1'?Array.from({length:100},(_,i)=>({...pull,number:i+2})):[pull]);
  });
  const history=await reader.api.pulls(branch);
  assert.equal(history.length,101);
  assert.equal(history.at(-1)?.state,'merged');
});

test('only a ref 404 represents an absent branch',async()=>{
  for (const status of [401,403,429,500]) {
    const reader=githubReader(async()=>new Response(null,{status}));
    await assert.rejects(reader.api.ref(branch),/HTTP/);
  }
  const reader=githubReader(async()=>new Response(null,{status:404}));
  assert.equal(await reader.api.ref(branch),null);
  await assert.rejects(reader.api.pulls(branch),/HTTP/);
  await assert.rejects(reader.api.ref('nightguard/../main'),/Unexpected/);
});

test('historical replay is blocked even with repository push access',async()=>{
  const reader=githubReader(async url=>{
    const path=new URL(String(url)).pathname;
    if (path.endsWith('/main')) return Response.json(main);
    if (path.endsWith('/pulls')) return Response.json([]);
    if (path.endsWith(branch)) return new Response(null,{status:404});
    return Response.json({...repo,permissions:{push:true}});
  },'test-only');
  const result=await preflight(reader,'.',{run:'test',attempts:1,source:'historical fixture',
    patch:{type:'patched',sha:head,parent:'c'.repeat(40),branch},local:'ACCEPT',
    outcome:'UNVERIFIED',reason:'publication disabled'});
  assert.equal(result.status,'BLOCKED');
  assert.ok('remote' in result);
  assert.deepEqual(result.remote,{type:'mainMoved'});
  assert.ok(result.blockers.includes('historical or unknown source'));
});

test('archived repositories and malformed PRs fail closed',async()=>{
  await assert.rejects(githubReader(async()=>Response.json({...repo,archived:true})).metadata());
  await assert.rejects(githubReader(async()=>Response.json([{...pull,draft:null}])).api.pulls(branch));
});
