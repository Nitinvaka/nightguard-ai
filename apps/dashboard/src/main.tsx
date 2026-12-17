import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SummarySchema } from '@nightguard/contracts';
import './style.css';

function Dashboard() {
  const [status, setStatus] = useState('Connecting…');
  const [counts, setCounts] = useState<ReturnType<typeof SummarySchema.parse>>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const response = await fetch('/api/demo', {signal:controller.signal});
        if (!response.ok) throw Error();
        const data = await response.json();
        if (data.mode !== 'fixture') throw Error();
        setCounts(data.summary === null ? undefined : SummarySchema.parse(data.summary));
        setStatus(data.summary === null ? 'No results yet. Run npm run demo.' : 'Updated ' + new Date().toLocaleTimeString());
      } catch {
        if (!controller.signal.aborted) setStatus('Disconnected · Start the local API. Any displayed counts are stale.');
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  return <main>
    <header>◈ NightGuard AI <small>OFFLINE FIXTURES</small></header>
    <h1>Mission control</h1><p role="status">{status}</p>
    <section>{['Scout','Strategist','Engineer','Guardian'].map((name,i) =>
      <article key={name}><small>0{i+1}</small><h2>{name}</h2>
      {i>1 ? 'Not connected' : i===0 ? 'Validate findings' : 'Assess scope'}</article>)}</section>
    {counts && <p>{counts.approved} approved for patching · {counts.deferred} deferred</p>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Dashboard/>);
