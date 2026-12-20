import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Zap, LockKeyhole, RefreshCw, ChevronRight, ChevronLeft, ChevronDown, X, ShieldAlert,
  Eye, UserRoundMinus, Clock3, SlidersHorizontal, ChartNoAxesCombined, FileSearch, Scale,
  LogIn, Users, PlugZap, CircleAlert, ListFilter, ShieldCheck } from 'lucide-react';
import { areas, windows, clock, date, validKey, loadAudit, safeMessage, pageSize } from './auditDashboard.js';
import './AuditDashboard.css';

const icons = { access:LogIn,accounts:Users,chargers:PlugZap,reviews:FileSearch,disputes:Scale,analytics:ChartNoAxesCombined };
const initial = { area:'all', hours:24, cursors:[] };
function Filter({ label, options, value, change, icon:Icon }) {
  return <label className="filter">
    <Icon size={16}/><select aria-label={label} value={value} onChange={e => change(e.target.value)}>
      {Object.entries(options).map(([k,v]) => <option value={k} key={k}>{v}</option>)}
    </select><ChevronDown size={15}/>
  </label>;
}
function Metric({ label, value, icon:Icon, tone, hint }) {
  return <div className={'metric '+tone}>
    <span className="tile"><Icon size={21}/></span>
    <div><p>{label}</p><strong>{value}</strong></div>
    <small>{hint}</small>
  </div>;
}
function Signal({ row }) {
  return row.rapidReadActor ? <span className="flag"><ShieldAlert size={14}/>Rapid reads</span> :
    <span className="quiet" aria-label="No signal">—</span>;
}
function EventIcon({ row }) {
  const Icon = icons[row.area];
  return <span className={'event-icon '+row.area}><Icon size={17}/></span>;
}
function Details({ row, dismiss }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={ref} aria-labelledby="detail-title" onCancel={dismiss}
    onClick={e => { if (e.target === ref.current) dismiss(); }}>
    <article>
      <div className="line"><EventIcon row={row}/><button className="icon" aria-label="Close details" onClick={dismiss}><X size={18}/></button></div>
      <h2 id="detail-title">{row.label}</h2>
      <p>{areas[row.area]} · {date(row.at)} {new Date(row.at).toLocaleDateString('en-GB',{ year:'numeric',timeZone:'Asia/Kolkata' })} · {clock(row.at)} IST</p>
      <dl>
        <div><dt>Admin reference</dt><dd>{row.actor}</dd></div>
        {row.target && <div><dt>Target reference</dt><dd>{row.target}</dd></div>}
        <div><dt>Event reference</dt><dd>{row.event}</dd></div>
      </dl>
      {row.rapidReadActor ? <div className="notice"><Signal row={row}/>
        <p>This admin made at least five sensitive reads within ten minutes during the selected period. Review the context before taking action.</p>
      </div> : <p>No rapid-read signal for this admin in the selected period.</p>}
    </article>
  </dialog>;
}

function Dashboard() {
  const key = useRef(null);
  if (key.current === null) {
    const fragment = location.hash.slice(1);
    history.replaceState(null,'',location.pathname);
    key.current = validKey(fragment) ? fragment : '';
  }
  const [locked,setLocked] = useState(!key.current);
  const [result,setResult] = useState(null);
  const [state,setState] = useState(initial);
  const [detail,select] = useState(null);
  const active = useRef(null);
  const title = useRef(null);
  const page = result?.page;
  const number = state.cursors.length+1;
  const start = (number-1)*pageSize;
  function lock() {
    active.current?.abort();
    key.current = '';
    select(null);
    setResult(null);
    setState(initial);
    setLocked(true);
  }
  function change(next = {}) {
    active.current?.abort();
    select(null);
    setResult(null);
    setState({ area:state.area,hours:state.hours,cursors:[],...next });
  }
  function turn(cursors) {
    change({ cursors,snapshot:page.snapshot });
    title.current?.focus({ preventScroll:true });
    title.current?.scrollIntoView({ block:'nearest' });
  }
  useEffect(() => {
    if (locked) return;
    const timer = setTimeout(lock,15*60000);
    window.addEventListener('pagehide',lock);
    return () => { clearTimeout(timer); window.removeEventListener('pagehide',lock); };
  },[locked]);
  useEffect(() => {
    if (locked) return;
    const task = new AbortController();
    active.current = task;
    const timer = setTimeout(() => {
      task.abort();
      setResult({ error:safeMessage(503) });
    },45000);
    loadAudit(state,key.current,task.signal).then(data => {
      if (!task.signal.aborted) setResult({ page:data });
    }).catch(error => {
      if (task.signal.aborted) return;
      if ([401,403,404].includes(error?.status)) lock();
      else setResult({ error:safeMessage(error?.status) });
    }).finally(() => clearTimeout(timer));
    return () => { task.abort(); clearTimeout(timer); };
  },[state,locked]);
  return <>
    <header><div className="wrap line">
      <div className="brand"><span><Zap fill="currentColor" size={22}/></span>WattHood<small>Admin</small></div>
      <div className="tools"><span className="sandbox">Sandbox</span>
        {!locked && <button className="icon" onClick={lock} aria-label="Lock dashboard" title="Lock dashboard"><LockKeyhole size={16}/></button>}
      </div>
    </div></header>
    <main className="wrap">
      {locked ? <section className="panel message"><LockKeyhole/><h1>Dashboard locked</h1>
        <p>Reopen the private link from PowerShell while the preview is running.</p></section> : <>
        <div className="line heading">
          <div><h1>Audit log</h1><p>Admin activity and security signals</p></div>
          <div className="tools">
            <Filter label="Time window" options={windows} value={state.hours} change={hours => change({ hours:Number(hours) })} icon={Clock3}/>
            <button className="primary" disabled={!result} onClick={() => change()}><RefreshCw size={16}/>Refresh</button>
          </div>
        </div>
        {page && <section className="metrics" aria-label="Security signals across all areas">
          <Metric icon={Eye} tone="green" label="Sensitive reads" value={page.sensitiveReads} hint="Inspections and evidence views"/>
          <Metric icon={UserRoundMinus} tone="blue" label="Suspensions" value={page.suspensions} hint="Accounts and chargers"/>
          <Metric icon={ShieldAlert} tone="amber" label="Flagged admins" value={page.rapidReadActors} hint="5+ sensitive reads in 10 minutes"/>
        </section>}
        {page && <div className="line meta"><small>Signals cover all areas</small>
          <small>Updated {date(page.until)}, {clock(page.until)} IST</small></div>}
        <section className="panel" aria-busy={!result}>
          <div className="line bar">
            <h2 tabIndex="-1" ref={title}>Activity {page && <span className="count">{page.total}</span>}</h2>
            <Filter label="Activity area" options={areas} value={state.area} change={area => change({ area })} icon={SlidersHorizontal}/>
          </div>
          {!result ? <div className="message" role="status"><RefreshCw className="spin"/>Loading activity…</div> :
            result.error ? <div className="message" role="alert"><CircleAlert/><p>{result.error}</p>
              <button className="primary" onClick={() => change()}>Try again</button></div> :
            !page.total ? <div className="message" role="status"><ListFilter/><h2>No matching events</h2>
              <p>Choose another area or a longer time window.</p>
              <button className="outline" onClick={() => change(initial)}>Reset filters</button></div> : <>
            <div className="grid labels" aria-hidden="true"><span>Event</span><span>Area</span><span>Admin ref.</span><span>Time (IST)</span><span>Signal</span></div>
            <ul>{page.items.map(row => <li key={row.event}><button className="grid event" aria-haspopup="dialog" onClick={() => select(row)}>
              <span className="event-name"><EventIcon row={row}/>{row.label}</span>
              <span className="category">{areas[row.area]}</span>
              <span className="actor"><span>Admin </span>{row.actor.slice(0,8)}</span>
              <time dateTime={row.at}>{date(row.at)}<span>{clock(row.at)}</span></time>
              <span className="signal"><Signal row={row}/></span><ChevronRight className="arrow" size={16}/>
            </button></li>)}</ul>
            <div className="line pagination">
              <span role="status">{start+1}–{start+page.items.length} of {page.total} events</span>
              <div className="tools">
                <button className="outline" aria-label="Previous page" disabled={number===1}
                  onClick={() => turn(state.cursors.slice(0,-1))}><ChevronLeft size={15}/>Previous</button>
                <button className="outline" aria-label="Next page" disabled={!page.nextCursor}
                  onClick={() => turn([...state.cursors,page.nextCursor])}>Next<ChevronRight size={15}/></button>
              </div>
            </div>
          </>}
        </section>
        <footer><ShieldCheck size={15}/>Synthetic data only · Admin and target IDs are masked.</footer>
        {detail && <Details row={detail} dismiss={() => select(null)}/>}
      </>}
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<Dashboard/>);
