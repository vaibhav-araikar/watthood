import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Zap, LockKeyhole, RefreshCw, History, ArrowRight, CalendarClock, Radar, FlaskConical,
  ShieldCheck, Eye, CircleCheck, Info, PencilLine, X, Undo2 } from 'lucide-react';
import { fields, reasons, validKey, mayEdit, exchange, inspectDraft, formValues,
  reapply, prepare, safeMessage } from './settingsDashboard.js';
import './SettingsDashboard.css';

const time = new Intl.DateTimeFormat('en-GB',{ timeZone:'Asia/Kolkata',day:'numeric',month:'short',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23' });

function Changes({ changes, before }) {
  return <dl>{fields.filter(f => Object.hasOwn(changes,f.key)).map(f =>
    <div key={f.key}><dt>{f.label}</dt><dd>
      {before && <><span>{before[f.key]}</span><ArrowRight size={15} aria-label="to"/></>}
      {changes[f.key]} {f.unit}
    </dd></div>)}</dl>;
}
function Timeline({ history }) {
  return <aside className="panel">
    <h2><History size={20}/>Revision history</h2>
    <p>Latest {history.length} of {history[0]?.revision ?? 0} · Times in IST</p>
    {!history.length && <p>No changes yet.</p>}
    <ol>{history.map(item => <li key={item.revision}>
      <div className="row"><strong>Revision {item.revision}</strong>
        <span className={'tag '+item.reason}>{reasons[item.reason]}</span></div>
      <time dateTime={item.changedAt}>{time.format(new Date(item.changedAt))}</time>
      <Changes changes={item.changes}/>
    </li>)}</ol>
  </aside>;
}
function Group({ title,icon:Icon,subtitle,list,draft,edit,change,errors,values }) {
  return <section className="panel">
    <div className="heading"><span className="tile"><Icon size={22}/></span>
      <div><h2>{title}</h2><p>{subtitle}</p></div></div>
    <div className="fields">{list.map(f => {
      const invalid = errors[f.key];
      const changed = draft[f.key] !== String(values[f.key]);
      return <div key={f.key}>
        <label htmlFor={f.key}>{f.label}</label>
        <div className={'box'+(invalid ? ' invalid' : changed ? ' changed' : '')}>
          <input id={f.key} value={draft[f.key]} inputMode="numeric" autoComplete="off" readOnly={!edit}
            aria-invalid={!!invalid} aria-describedby={f.key+'-hint'} onChange={e => change(f.key,e.target.value)}/>
          <span>{f.unit}</span>
        </div>
        <small id={f.key+'-hint'} className={invalid ? 'danger' : ''}>
          {invalid || (changed ? 'Saved value '+values[f.key]+' '+f.unit :
            f.min+'–'+f.max+' '+f.unit+(f.step > 1 ? ' · Step '+f.step : ''))}
        </small>
      </div>;
    })}</div>
  </section>;
}
function Review({ snapshot, changes, reason, choose, close, submit }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={ref} aria-labelledby="review-title" onCancel={close}>
    <div className="row"><h2 id="review-title">Review changes</h2>
      <button className="icon" aria-label="Close review" onClick={close}><X size={18}/></button></div>
    <p>Compare your draft with revision {snapshot.revision}. Saving updates the sandbox only.</p>
    <Changes changes={changes} before={snapshot.values}/>
    <label htmlFor="reason">Reason for change</label>
    <select id="reason" value={reason} onChange={e => choose(e.target.value)}>
      <option value="">Select a reason</option>
      {Object.entries(reasons).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
    </select>
    <div className="actions"><button onClick={close}>Back</button>
      <button className="primary" disabled={!reason} onClick={submit}>Save revision</button></div>
  </dialog>;
}
function Dashboard({ access, lock }) {
  const [state,setState] = useState(null);
  const [draft,setDraft] = useState({});
  const [reason,choose] = useState('');
  const [review,setReview] = useState(false);
  const [busy,setBusy] = useState(true);
  const [notice,tell] = useState('');
  const [error,warn] = useState('');
  const [pending,hold] = useState(null);
  const active = useRef(null);
  const feedback = useRef(null);
  useEffect(() => {
    if (!busy && (error || notice || pending?.loaded)) {
      feedback.current?.scrollIntoView({ block:'nearest' });
    }
  },[busy,error,notice,pending]);
  function reset(latest) {
    setDraft(formValues(latest.values));
    choose('');
    hold(null);
    warn('');
    tell('');
  }
  async function run(task={}) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(45000)]);
    setBusy(true);
    setReview(false);
    warn('');
    tell('');
    let { send,conflict,saved } = task;
    try {
      if (send) {
        try {
          saved = await exchange(access,signal,send);
        } catch (err) {
          if (err.status !== 409) throw err;
          conflict = send;
        }
        send = undefined;
      }
      const latest = await exchange(access,signal);
      if (controller.signal.aborted) return;
      if (saved && latest.revision < saved.revision) throw new Error();
      if (conflict && latest.revision <= conflict.revision) throw new Error();
      setState(latest);
      reset(latest);
      if (saved) tell('Saved revision '+saved.revision+'. Showing revision '+latest.revision+'.');
      if (conflict && mayEdit(latest)) hold({ conflict,loaded:true });
      else if (conflict) warn('Your edit was declined. The latest settings are read-only.');
    } catch (err) {
      if (controller.signal.aborted) return;
      if ([401,403,404].includes(err.status)) return lock();
      if (send && err.status === 400) {
        hold(null);
        warn(safeMessage(400));
      } else {
        // Preserve the exact command only when the write outcome is unknown.
        // After a confirmed save, retry only the read.
        hold({ send,conflict,saved });
        warn((saved ? 'Revision '+saved.revision+' was saved. Refresh to see the latest values. ' :
          conflict ? 'A competing edit was detected. Reload to compare. ' :
          send ? 'Save unconfirmed. Retry the same request. ' : '')+safeMessage(err.status));
      }
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    run();
    return () => active.current?.abort();
  },[]);
  const { errors,changes,dirty } = state ? inspectDraft(state.values,draft) : {};
  const edit = mayEdit(state) && !busy && !pending;
  const change = (k,value) => {
    if (!edit) return;
    warn('');
    tell('');
    setDraft(prev => ({ ...prev,[k]:value }));
  };
  const count = Object.keys(changes ?? {}).length;
  const props = { draft,edit,errors,change,values:state?.values };
  const conflict = pending?.loaded && pending.conflict;
  return <main>
    <div className="row intro"><div><h1>Platform settings</h1>
      <p>Configure charger discovery and booking rules in the sandbox.</p></div>
      <button disabled={busy || !!pending || dirty} onClick={() => run()}><RefreshCw size={16}/>{busy ? 'Working…' : 'Refresh'}</button>
    </div>
    <div ref={feedback}>
    {notice && <div role="status" className="message"><CircleCheck size={19}/>{notice}</div>}
    {error && <div className="message warn" role="alert"><Info size={19}/><span>{error}</span>
      {pending && <button disabled={busy} onClick={() => run(pending)}>{pending.send ? 'Retry save' : 'Retry loading'}</button>}</div>}
    {conflict && <section className="panel compare" role="alert"><h2>Settings changed elsewhere</h2>
      <p>Your draft used revision {conflict.revision}. Compare the latest values on the left with your proposal on the right.</p>
      <Changes changes={conflict.changes} before={state.values}/>
      <div className="actions"><button onClick={() => reset(state)}>Use latest</button>
        <button className="primary" onClick={() => {
          setDraft(reapply(state,conflict));
          hold(null);
          choose('');
          tell('Draft restored. Check the values and review again before saving.');
        }}>Restore my draft</button></div></section>}
    </div>
    {!state && busy && <p role="status">Loading sandbox settings…</p>}
    {state && <div className="layout">
      <div className="editor">
        <div className="row access"><strong>Revision {state.revision}</strong>
          {mayEdit(state) ? <span><ShieldCheck size={16}/>Manager</span> : <span><Eye size={16}/>Read-only</span>}</div>
        <Group {...props} title="Charger discovery" icon={Radar}
          subtitle="Set the search area and number of nearby chargers." list={fields.slice(0,3)}/>
        <Group {...props} title="Booking rules" icon={CalendarClock}
          subtitle="Set how early drivers can book and how long they can charge." list={fields.slice(3)}/>
        {mayEdit(state) ? <div className="row footer">
          <span>{Object.keys(errors).length ? 'Check highlighted fields' : count ? count+' unsaved change'+(count===1?'':'s') : 'No unsaved changes'}</span>
          <div className="actions">
            <button disabled={!edit || !dirty} onClick={() => reset(state)}><Undo2 size={15}/>Discard</button>
            <button className="primary" disabled={!edit || !count || !!Object.keys(errors).length}
              onClick={() => setReview(true)}><PencilLine size={16}/>Review changes</button>
          </div></div> : <p className="readonly">{state.revision===500 ? 'The sandbox revision limit has been reached.' : 'You can view settings and history. Editing requires manager access.'}</p>}
        <p className="note"><FlaskConical size={16}/>Sandbox changes leave live bookings, discovery and fees unchanged.</p>
      </div>
      <Timeline history={state.history}/>
    </div>}
    {review && <Review snapshot={state} changes={changes} reason={reason} choose={choose}
      close={() => setReview(false)} submit={() => run({ send:prepare(state,draft,reason) })}/>}
  </main>;
}
function App() {
  const [access,setAccess] = useState(() => {
    const key = location.hash.slice(1);
    history.replaceState(null,'','/');
    return validKey(key) ? key : '';
  });
  const lock = () => setAccess('');
  useEffect(() => {
    window.addEventListener('pagehide',lock);
    const timer = setTimeout(lock,20*60*1000);
    return () => { window.removeEventListener('pagehide',lock); clearTimeout(timer); };
  },[]);
  return <>
    <header><div className="row bar">
      <div className="brand"><span><Zap size={21} fill="currentColor"/></span>WattHood <b>Admin</b></div>
      <div className="actions"><span className="sandbox">Sandbox</span>
        {access && <button aria-label="Lock dashboard" onClick={lock}><LockKeyhole size={15}/><span>Lock</span></button>}</div>
    </div></header>
    {access ? <Dashboard access={access} lock={lock}/> :
      <main className="locked"><LockKeyhole size={32}/><h1>Dashboard locked</h1>
        <p>Reopen a private link from the running preview to continue.</p></main>}
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
