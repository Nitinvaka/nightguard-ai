import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Brand,Icon} from './art';
import {Views,stamp,tabs,type Tab} from './views';
import {refresh,type Feed} from './feed';
import './style.css';

type Source='live'|'rehearsal';
function useFeed(selected:string,details:boolean,source:Source){
  const [state,set]=useState<{key:string;data?:Feed;error?:string}>({key:''});
  const [retrying,pending]=useState(false);
  const [retry,reload]=useState(0);
  useEffect(()=>{
    let timer:number,controller:AbortController|undefined,previous:Feed|undefined;
    function stop(){clearTimeout(timer);controller?.abort();}
    async function poll(){
      stop();
      if(document.hidden)return;
      const c=controller=new AbortController();
      const timeout=window.setTimeout(()=>c.abort('timeout'),15000);
      try{
        const data=await refresh(c.signal,selected,previous,details,source);
        if(!c.signal.aborted){pending(false);previous=data;set({key:selected,data});}
      }catch(error){
        if(controller!==c || (c.signal.aborted&&c.signal.reason!=='timeout'))return;
        pending(false);
        const message=error instanceof Error && error.message==='Unavailable'?'Database unavailable':'Disconnected';
        set(old=>({key:selected,data:old.key===selected?old.data:undefined,error:message}));
      }finally{
        clearTimeout(timeout);
        if(source==='live'&&controller===c&&(!c.signal.aborted||c.signal.reason==='timeout')&&!document.hidden)
          timer=window.setTimeout(poll,5000);
      }
    }
    void poll();
    document.addEventListener('visibilitychange',poll);
    return ()=>{stop();controller=undefined;document.removeEventListener('visibilitychange',poll);};

  },[selected,retry,details,source]);
  return {...(state.key===selected?state:{}),retrying,retry:()=>{pending(true);reload(i=>i+1);}};
}
function route():Tab{
  const key=location.hash.slice(1);
  return Object.hasOwn(tabs,key)?key as Tab:'overview';
}
function Dashboard(){
  const [source,switchTo]=useState<Source>('live');
  return <Workspace key={source} source={source} switchTo={switchTo}/>;
}
function Workspace({source,switchTo}:{source:Source;switchTo:(s:Source)=>void}){
  const archived=source==='rehearsal';
  const [tab,navigate]=useState(route);
  const [menu,toggle]=useState(false);
  const [selected,select]=useState('');
  const {data,error,retry,retrying}=useFeed(selected,!archived&&(tab==='review'||tab==='file'),source);
  const o=data?.overview;
  const trigger=useRef<HTMLButtonElement>(null);
  const rail=useRef<HTMLElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  function dismiss(){
    toggle(false);
    requestAnimationFrame(()=>trigger.current?.focus());
  }
  useEffect(()=>{
    document.title=(heading.current?.textContent??'Dashboard')+' · NightGuard AI';
    heading.current?.focus({preventScroll:true});
  },[tab]);
  useEffect(()=>{
    if(!menu)return;
    const narrow=matchMedia('(max-width:950px)');
    function resized(){if(!narrow.matches)toggle(false);}
    rail.current?.querySelector<HTMLElement>('a[aria-current]')?.focus();
    narrow.addEventListener('change',resized);
    return ()=>narrow.removeEventListener('change',resized);
  },[menu]);
  useEffect(()=>{
    function change(){navigate(route());toggle(false);window.scrollTo(0,0);}
    function close(e:KeyboardEvent){if(!menu)return;
      if(e.key==='Escape')dismiss();
      if(e.key!=='Tab')return;
      const items=rail.current?.querySelectorAll<HTMLElement>('button,a');
      const first=items?.[0],last=items?.[items.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
      if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
    window.addEventListener('hashchange',change);
    window.addEventListener('keydown',close);
    return ()=>{window.removeEventListener('hashchange',change);window.removeEventListener('keydown',close);};
  },[menu]);
  return <div className={menu?'menu':''}>
    <button className="skip" onClick={()=>heading.current?.focus()} inert={menu}>Skip to content</button>
    <button className="scrim" tabIndex={-1} aria-hidden="true" onClick={dismiss}/>
    <aside ref={rail} id="rail" role={menu?"dialog":undefined} aria-modal={menu||undefined} aria-label="Workspace navigation"><Brand/><button className="mobile dismiss" aria-label="Close menu" onClick={dismiss}><Icon name="close"/></button><nav aria-label="Workspace"><div className="over">Workspace</div>
      {(Object.keys(tabs) as Tab[]).map(k=><a key={k} href={'#'+k} onClick={()=>{toggle(false);requestAnimationFrame(()=>heading.current?.focus());}}
        aria-current={tab===k?'page':undefined}><Icon name={k}/>{archived&&k==='pulse'?'Shift history':tabs[k]}</a>)}</nav>
      <footer><div className="flex"><span className="avatar">NV</span><div><strong>Nitinvaka</strong><br/><small>Repository owner</small></div></div></footer>
    </aside>
    <main inert={menu}><div className="top">
      <button ref={trigger} className="mobile" aria-controls="rail" aria-expanded={menu} aria-label="Menu" onClick={()=>toggle(!menu)}><Icon name="menu"/></button>
      <Icon name="repo"/><strong>{o?.repository??'nightguard-ai'}</strong>
      <span className="tiny"><Icon name="branch"/>{o?.branch??'—'}</span>
      <span className={'tag push '+(error?'warn':o?.source==='live'?'good':'preview')} role="status">
        <i className="dot"/>{error??(o?.source==='live'?'Live SQLite':o?'Rehearsal':'Connecting…')}</span></div>
      <div className="page">
      <div className="mode" role="group" aria-label="Data source">
        {(['live','rehearsal'] as const).map(s=><button key={s} aria-pressed={source===s} onClick={()=>{
          if(s===source)return;
          location.hash='overview';window.scrollTo(0,0);switchTo(s);
        }}><Icon name={s==='live'?'pulse':'clock'}/>{s==='live'?'Live monitoring':'PR #3 rehearsal'}</button>)}
      </div>
      {archived&&<p className="archive">Historical evidence · rehearsal/quantity-import · No agents or GitHub writes</p>}
      <div className="head"><div><h1 tabIndex={-1} ref={heading}>{archived&&tab==='pulse'?'Shift history':tabs[tab]}</h1>
        <p>{o?(error?'Last successful read':'Database read')+' · '+stamp(o.snapshotAt)+' IST':'Omega Supervisor'}</p></div>
        {!archived&&(data||selected)&&<select aria-label="Select shift" value={selected} onChange={e=>select(e.target.value)}>
          <option value="">Follow latest shift</option>
          {!data&&selected&&<option value={selected}>Loading selected shift…</option>}
          {data?.runs.map(r=><option key={r.id} value={r.id}>{stamp(r.startedAt)} · {r.id.slice(0,7)}</option>)}</select>}
      </div>
      {error&&<div className="alert flex" role="alert">{data?'Stale data · '+o?.source+' · '+o?.branch:archived?'PR #3 archive unavailable. Check the audit file and restart the updated launcher.':'Unable to read Supervisor evidence. Restart the updated launcher.'}
        <button className="ghost push" disabled={retrying} onClick={retry}>{retrying?"Retrying…":"Retry"}</button>
        {selected&&<button className="ghost" onClick={()=>select('')}>Latest</button>}</div>}
      {data?<Views {...{tab,data,selected}} stale={!!error}/>:!error&&<section className="loading card" aria-label="Loading shift">
        <p role="status">{archived?'Reading the PR #3 audit…':'Reading Supervisor checkpoints…'}</p>
        <div aria-hidden="true"><i/><i/><i/></div>
      </section>}
    </div></main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Dashboard/>);
