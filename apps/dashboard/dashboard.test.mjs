import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {supervisorDatabase} from '@nightguard/storage';
import {buildApi} from '../api/dist/app.js';

test('React views follow shifts, paginate, reject unavailable evidence and resume',async t=>{
  const root=fileURLToPath(new URL('.',import.meta.url));
  const vite=await createServer({root,configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
    optimizeDeps:{noDiscovery:true},appType:'custom'});
  t.after(()=>vite.close());
  const {refresh}=await vite.ssrLoadModule('/src/feed.ts');
  const {Views,tabs}=await vite.ssrLoadModule('/src/views.tsx');
  const {Playback,eventDelay,guidePositions}=await vite.ssrLoadModule('/src/playback.tsx');
  const milestones=['scan','selected','patched','localPassed','cloudVerified','closedUnmerged'].map(kind=>({kind}));
  assert.deepEqual(guidePositions([{kind:'begin'},...milestones]),[1,2,3,4,5,6]);
  assert.equal(guidePositions(milestones.slice(1)),null);
  assert.equal(guidePositions([...milestones].reverse()),null);
  const times=[0,100,2100,360000].map((n,i)=>({seq:i+1,kind:'begin',state:'PREFLIGHT',recordedAt:new Date(n).toISOString()}));
  assert.equal(eventDelay(times,0,1),1300);
  assert.equal(eventDelay(times,1,2),1000);
  assert.equal(eventDelay(times,2,1),3500);
  const replay=renderToStaticMarkup(createElement(Playback,{events:times,stages:[],stale:true}));
  assert.match(replay,/Shift started/);
  assert.match(replay,/disabled=""[^>]*>Play/);
  assert.match(renderToStaticMarkup(createElement(Playback,{events:[],stages:[],stale:false})),/No recorded events/);
  const dir=mkdtempSync(join(tmpdir(),'ng-ui-'));
  const path=join(dir,'evidence.sqlite');
  const store=supervisorDatabase(path);
  const api=buildApi({path});
  t.after(async()=>{await api.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const {db}=store;
  const request=globalThis.fetch;
  t.after(()=>{globalThis.fetch=request;});
  const read=async url=>{
    const r=await api.inject(url);
    return new Response(r.body,{status:r.statusCode});
  };
  globalThis.fetch=read;
  const signal=new AbortController().signal;
  assert.equal((await refresh(signal,'')).current,undefined);
  const insert=db.prepare("INSERT INTO events VALUES(?,?,NULL,NULL,?,'progress',NULL,'SCAN',1)");
  for(const id of ['old','latest']){
    db.prepare("INSERT INTO runs VALUES(?,'Nitinvaka/nightguard-ai',1,0,?)").run(id,
      JSON.stringify({step:'FINISHED',attempt:0,calls:0,modelLimit:2,deadline:5000,drainAt:4000}));
    if(id==='old')insert.run(1,id,1);
  }
  store.write(()=>{for(let i=2;i<=103;i++)insert.run(i,'latest',i);});
  const data=await refresh(signal,'',undefined,false,'live');
  globalThis.fetch=async()=>Response.json(data.overview);
  await assert.rejects(refresh(signal,'',data,false,'rehearsal'),/Source changed/);
  globalThis.fetch=read;
  assert.equal(data.events.length,102);
  const render=(tab,stale=false)=>renderToStaticMarkup(createElement(Views,{tab,data,selected:'',stale}));
  for(const tab of Object.keys(tabs))assert.ok(render(tab).length);
  assert.match(render('overview'),/Awaiting scan evidence/);
  assert.match(render('file'),/Scan unavailable/);
  assert.match(render('file'),/No scan evidence/);
  assert.match(render('issue'),/No scan evidence/);
  globalThis.fetch=async()=>new Response(null,{status:503});
  await assert.rejects(refresh(signal,'',data),/Unavailable/);
  assert.match(render('overview',true),/Last known status/);
  globalThis.fetch=async()=>Response.json({source:'live'});
  await assert.rejects(refresh(signal,'',data));
  globalThis.fetch=read;
  insert.run(107,'latest',107);
  const recovered=await refresh(signal,'',data);
  assert.equal(recovered.events.length,103);
  assert.equal(recovered.events.at(-1).seq,107);
  assert.equal(data.events.length,102);
  const old=await refresh(signal,'old',recovered);
  assert.deepEqual(old.events.map(e=>e.seq),[1]);

  const baseline='a'.repeat(40),candidate='b'.repeat(40);
  const repo='Nitinvaka/nightguard-ai';
  const task=JSON.stringify([repo,baseline,'issue']);
  db.prepare('INSERT INTO tasks VALUES(?,?,?,?,?)').run(task,repo,baseline,'issue',
    JSON.stringify({run:'latest',step:'PAUSED',attempt:2,candidate,resume:'PUBLISH'}));
  db.prepare("INSERT INTO run_tasks VALUES('latest',?)").run(task);
  db.prepare("INSERT INTO attempts VALUES(?,2,'latest',?,'PAUSED')").run(task,candidate);
  const saved=await refresh(signal,'',recovered,true);
  const view=(tab,data,stale=false)=>renderToStaticMarkup(createElement(Views,{tab,data,selected:'',stale}));
  assert.match(view('file',saved),/Reconcile interrupted work/);
  const {duration,summarize}=await vite.ssrLoadModule('/src/morning.tsx');
  assert.equal(duration(24197),'24.2 s');
  assert.equal(duration(null),'Unknown');
  assert.equal(duration(3661000),'1h 1m');
  assert.equal(summarize(saved).count,1);
  const sample=structuredClone(saved);
  sample.current.scan={revision:baseline,gate:'ERROR',unresolved:1,analyzedAt:new Date(0).toISOString()};
  sample.findings=[{issue:'issue',rule:'typescript:S7773'}];
  sample.report.tasks[0].step='RESOLVED';
  sample.evidence[0].task.step='RESOLVED';
  sample.evidence[0].cloud={revision:candidate,gate:'OK',originalFixed:true,open:0};
  assert.match(view('file',sample),/Failed → Passed/);
  assert.equal(summarize(sample).count,0);
  sample.evidence[0].cloud.revision=baseline;
  assert.doesNotMatch(view('file',sample),/Failed → Passed/);
  sample.report.tasks=[];
  assert.equal(summarize(sample).count,1);
  assert.match(view('review',saved),/Attempt 2 of 2/);
  assert.match(view('clock',saved),/Attempt budget exhausted/);
  assert.match(view('clock',saved),/Reconcile the interrupted operation/);
  assert.match(view('clock',saved,true),/Reconnect before acting/);
  globalThis.fetch=async url=>{
    const r=await read(url);
    if(!url.includes('/tasks/'))return r;
    const result=await r.json();
    result.task.candidate='c'.repeat(40);
    return Response.json(result);
  };
  const changed=await refresh(signal,'',saved,true);
  assert.match(view('review',changed),/Task details unavailable/);
  assert.equal(changed.evidence.length,0);
});

test('PR #3 comparison reveals only recorded stages and rejects unrelated evidence',async t=>{
  const root=fileURLToPath(new URL('.',import.meta.url));
  const vite=await createServer({root,configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
    optimizeDeps:{noDiscovery:true},appType:'custom'});
  t.after(()=>vite.close());
  const {Change}=await vite.ssrLoadModule('/src/change.tsx');
  const {default:src}=await vite.ssrLoadModule('/src/pr3.json');
  const {issue,baseline,candidate,rule,file,line}=src;
  assert.equal(src.before[3],'  const quantity = parseInt(raw, 10);');
  assert.equal(src.after[3],'  const quantity = Number.parseInt(raw, 10);');
  const task={id:'task',pr:3,issue,baseline,candidate,runId:'run'};
  const record={source:'rehearsal',branch:'rehearsal/quantity-import',task,
    attempts:[{candidate,runId:'run',checks:{compiled:true,passed:true,testCount:10}}],
    cloud:{revision:candidate,gate:'OK',originalFixed:true}};
  const data={overview:{source:'rehearsal'},current:{run:{id:'run'},scan:{revision:baseline}},
    findings:[{issue,rule,file,line}],events:['scan','patched','localPassed','cloudVerified'].map((kind,i)=>({kind,seq:i+1}))};
  const render=position=>renderToStaticMarkup(createElement(Change,{data,record,position}));
  assert.equal(render(0),'');
  assert.match(render(1),/parseInt/);
  assert.doesNotMatch(render(1),/Number.parseInt/);
  assert.match(render(2),/Number.parseInt/);
  assert.doesNotMatch(render(2),/Guardian/);
  assert.match(render(3),/10 tests/);
  assert.doesNotMatch(render(3),/Original issue fixed/);
  assert.match(render(4),/Original issue fixed/);
  data.overview.source='live';
  assert.equal(render(4),'');
  data.overview.source='rehearsal';
  task.candidate='f'.repeat(40);
  assert.equal(render(4),'');
});
