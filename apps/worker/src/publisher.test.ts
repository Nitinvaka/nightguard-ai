import assert from 'node:assert/strict';
import test from 'node:test';
import { approvedDraft, monitorDraft, publish, type GitHubPort, type Pull } from './publisher.js';
import type { Snapshot, Ticket } from './supervisor.js';

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const s:Snapshot = {run:'trial',repository:'offline/fixture',baseline:base,candidate:head,
  issue:'sample',step:'PUBLISH',attempt:1,version:1,calls:1,failures:0,
  deadline:100,drainAt:90,modelLimit:2,publish:true};
const ticket:Ticket = {...s,id:'job',actor:'Publisher',step:'PUBLISH'};
const patch = {type:'patched',sha:head,parent:base,branch:'nightguard/local-trial-1'} as const;
const passed = {type:'localPassed'} as const;
const draft = approvedDraft(s,ticket,patch,passed)!;
const pull:Pull = {...draft,number:7,state:'open'};
const published = {type:'published',base,head,pr:7};

function fixture() {
  const state = {base,ref:null as string|null,pulls:[] as Pull[],writes:[] as string[]};
  const api:GitHubPort = {
    repository:s.repository,
    main:async()=>state.base,
    ref:async()=>state.ref,
    pulls:async()=>state.pulls,
    async createRef(branch,sha) {
      state.writes.push(branch);
      state.ref = sha;
      throw Error('lost ref response');
    },
    async createDraft(request) {
      state.writes.push('draft');
      state.pulls.push({...request,number:7,state:'open'});
      throw Error('lost PR response');
    }
  };
  return {state,api};
}

test('only approved pinned candidates can publish',async()=>{
  const {api,state} = fixture();
  for (const invalid of [
    approvedDraft({...s,publish:false},ticket,patch,passed),
    approvedDraft({...s,readOnly:true},ticket,patch,passed),
    approvedDraft(s,ticket,patch,{type:'regression'}),
    approvedDraft(s,ticket,{...patch,branch:'main'},passed),
    approvedDraft(s,{...ticket,attempt:2},patch,passed),
    approvedDraft(s,ticket,{...patch,sha:base},passed),
    {...draft,repository:'another/repo'}
  ]) assert.equal((await publish(api,invalid,base)).type,'scopeViolation');
  assert.deepEqual(state.writes,[]);
});

test('lost responses and repeated dispatch create one draft',async()=>{
  const {api,state} = fixture();
  for (const restore of [false,false,true]) assert.deepEqual(await publish(api,draft,base,restore),published);
  assert.deepEqual(state.writes,[patch.branch,'draft']);
  assert.deepEqual(state.pulls,[{...pull,base:'main',draft:true,head}]);
});

test('interrupted publication without PR evidence pauses without replay',async()=>{
  const {api,state} = fixture();
  for (const ref of [null,head,base]) {
    state.ref = ref;
    assert.equal((await publish(api,draft,base,true)).type,'ambiguous');
  }
  assert.deepEqual(state.writes,[]);
});

test('conflicts, closed PRs and duplicate PRs block creation',async()=>{
  const {api,state} = fixture();
  state.ref = base;
  assert.equal((await publish(api,draft,base)).type,'ambiguous');
  state.ref = head;
  for (const conflict of [{state:'closed'},{state:'merged'},{draft:false},{base:'dev'},
    {repository:'fork/repo'},{head:base},{number:0}] as const) {
    state.pulls = [{...pull,...conflict}];
    assert.equal((await publish(api,draft,base)).type,'ambiguous');
  }
  state.pulls = [pull,pull];
  assert.equal((await publish(api,draft,base)).type,'ambiguous');
  assert.deepEqual(state.writes,[]);
});

test('main advancing after ref creation stops the draft',async()=>{
  const {api,state} = fixture();
  api.createRef = async(_,sha)=>{state.ref=sha; state.base=head;};
  assert.equal((await publish(api,draft,base)).type,'mainMoved');
  assert.deepEqual(state.writes,[]);
});

test('a changed PR invalidates a green analysis',async()=>{
  const {api,state} = fixture();
  state.ref = head;
  state.pulls = [pull];
  const result = await monitorDraft(api,s.run,{...ticket,step:'CLOUD_CHECK',actor:'Guardian',pr:7},async pr=>{
    assert.equal(pr,7);
    state.pulls = [{...pull,number:8}];
    return {type:'analysis',revision:head,gate:'OK',originalFixed:true,newIssues:0};
  });
  assert.equal(result.type,'ambiguous');
});
