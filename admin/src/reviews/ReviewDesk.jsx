import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Zap, ShieldCheck, RefreshCw, Clock3, Flag, CircleCheck, EyeOff, Inbox, Star, ChevronRight,
  CarFront, House, LockKeyhole, Eye, History, Check, X, RotateCcw, ListFilter, AlertCircle } from 'lucide-react';
import { actions, choices, states, directions, reasons, parseQueue, readComment, decision,
  checkReceipt, filterRows, safeError } from './reviewDesk.js';
import './ReviewDesk.css';

function tabKey() {
  const storage = 'watthood.admin.review.preview';
  const hash = location.hash.slice(1);
  if (hash) history.replaceState(null, '', location.pathname);
  try {
    if (hash) sessionStorage.removeItem(storage);
    if (/^[a-f0-9]{64}$/.test(hash)) sessionStorage.setItem(storage, hash);
    return sessionStorage.getItem(storage);
  } catch { return hash; }
}
const key = tabKey();
async function send(url, body) {
  if (!key) throw { status: 401 };
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { 'X-WattHood-Review': '1', Authorization: 'Bearer ' + key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw { status: response.status };
  const result = await response.json();
  if (result.success !== true) throw new Error();
  return result.data;
}
const base = '/api/v1/admin/reviews/';
const groups = [
  ['all', 'All reviews', Inbox], ['pending', 'Pending', Clock3], ['reported', 'Reported', Flag],
  ['published', 'Published', CircleCheck], ['hidden', 'Hidden', EyeOff]
];
const timestamp = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata'
});
const time = value => timestamp.format(new Date(value));
const code = row => '#' + row.id.slice(-6).toUpperCase();
const past = { publish: 'Published', remove: 'Removed', reject: 'Rejected',
  report: 'Reported by recipient', dismiss: 'Report dismissed', restore: 'Restored' };

function Status({ row }) {
  return <span className={'badge ' + row.state}>{states[row.state]}</span>;
}
function Score({ row }) {
  return <span className="score" aria-label={row.rating + ' out of 5 stars'} role="img">
    {[1,2,3,4,5].map(i => <Star key={i} size={14} fill="currentColor" className={i > row.rating ? 'empty' : ''}/>)}
  </span>;
}
function Confirm({ row, action, cancel, accept }) {
  const dialog = useRef(null);
  const rule = actions[action];
  const positive = rule.to === 'published';
  const [reason, setReason] = useState(rule.reasons.length === 1 ? rule.reasons[0] : '');
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={dialog} aria-labelledby="confirm" onCancel={cancel}>
    <h2 id="confirm">{rule.label} · {code(row)}</h2>
    <p>{positive ? 'This rating will count toward the recipient’s average in this preview.' :
      'This review will stay out of the recipient’s list and rating average.'} The decision will be recorded.</p>
    {rule.reasons.length > 1 ? <label>Reason
      <select value={reason} onChange={e => setReason(e.target.value)}>
        <option value="">Select a reason</option>
        {rule.reasons.map(value => <option key={value} value={value}>{reasons[value]}</option>)}
      </select>
    </label> : <div className="note">{reasons[reason]}</div>}
    <div className="buttons"><button onClick={cancel}>Cancel</button>
      <button className={positive ? 'primary' : 'danger'} disabled={!reason}
        onClick={() => accept(action, reason)}>Confirm decision</button></div>
  </dialog>;
}

function Details({ row, comment, inspect, busy, choose, hide }) {
  return <>
    <div className="line"><span className="eyebrow">Review {code(row)}</span><Status row={row}/></div>
    <div className="summary"><h2>{directions[row.direction]}</h2><Score row={row}/></div>
    <div className="sub">Submitted {time(row.createdAt)} IST · Revision {row.revision}</div>
    {row.state === 'reported' && <div className="notice"><Flag size={17}/>
      <strong>{reasons[row.history[0].reason]}</strong> · Rating on hold</div>}
    {comment === null ? <section className="locked">
      <LockKeyhole size={22}/><h3>Comment protected</h3>
      <p>Inspection is logged and required before a decision.</p>
      <button className="primary" disabled={busy} onClick={inspect}><Eye size={17}/>Inspect review</button>
    </section> : <section className="opened">
      <div className="line"><span className="eyebrow">Review comment</span>
        <button className="plain" disabled={busy} onClick={hide}><EyeOff size={15}/>Hide</button></div>
      <blockquote dir="auto">{comment || 'No comment provided.'}</blockquote>
      <div className="buttons">{choices[row.state].map(action => {
        const rule = actions[action];
        const Icon = action === 'restore' ? RotateCcw : rule.to === 'published' ? Check : X;
        return <button disabled={busy} key={action} className={rule.to === 'published' ? 'primary' : 'danger'}
          onClick={() => choose(action)}><Icon size={17}/>{rule.label}</button>;
      })}</div>
    </section>}
    <div className="trail"><h3><History size={18}/>Decision history</h3>
      {row.revision > row.history.length && <p>Showing the latest 10 decisions.</p>}
      {row.history.length ? <ol>{row.history.map(event =>
        <li key={event.revision}><div><strong>{past[event.action]}</strong>
          <span>{reasons[event.reason]}</span></div><time dateTime={event.createdAt}>{time(event.createdAt)} IST</time></li>
      )}</ol> : <p>Waiting for the first decision.</p>}
    </div>
  </>;
}

function Desk() {
  const [rows, setRows] = useState([]);
  const [group, setGroup] = useState('all');
  const [direction, setDirection] = useState('all');
  const [selected, setSelected] = useState(null);
  const [comment, setComment] = useState(null);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const panel = useRef(null);
  const visible = filterRows(rows, group, direction);
  const row = visible.find(item => item.id === selected) ?? visible[0];
  const concealed = useRef(0);
  function hide() {
    concealed.current++;
    setAction(null);
    setComment(null);
  }
  function select(id) {
    hide();
    setNotice('');
    setSelected(id);
  }
  async function perform(work) {
    setBusy(true);
    setError('');
    setNotice('');
    hide();
    try { await work(); }
    catch (failure) {
      setRows([]);
      setError(safeError(failure));
    } finally { setBusy(false); }
  }
  const load = async () => setRows(parseQueue(await send(base + 'queue')));
  useEffect(() => {
    perform(load);
    const conceal = () => { if (document.hidden) hide(); };
    document.addEventListener('visibilitychange', conceal);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', conceal);
      window.removeEventListener('pagehide', hide);
    };
  }, []);
  useEffect(() => {
    if (comment === null) return;
    const timer = setTimeout(hide, 14 * 60000);
    return () => clearTimeout(timer);
  }, [comment]);
  function inspect() {
    perform(async () => {
      const start = concealed.current;
      const text = readComment(await send(base + row.id + '/inspect', {}), row);
      if (!document.hidden && start === concealed.current) setComment(text);
    });
  }
  function accept(name, reason) {
    if (busy || comment === null || action !== name) return;
    perform(async () => {
      const payload = decision(row, name, reason);
      const result = checkReceipt(await send(base + row.id + '/decision', payload), row, name);
      await load();
      setNotice('Decision recorded for ' + code(row) + ' · ' + result);
    });
  }
  return <>
    <header><div className="wrap bar">
      <div className="brand"><span><Zap size={21} fill="currentColor"/></span>WattHood <small>Admin</small></div>
      <span className="preview"><ShieldCheck size={16}/>Local preview</span>
    </div></header>
    <main className="wrap" aria-busy={busy}>
      <div className="title line"><div><h1>Review moderation</h1>
        <p>Inspect session reviews and resolve reports. All data is synthetic.</p></div>
        <button className="refresh" aria-label="Refresh queue" disabled={busy} onClick={() => perform(load)}>
          <RefreshCw size={16}/><span>Refresh</span></button></div>
      {error && <div className="message error" role="alert"><AlertCircle size={18}/>{error}</div>}
      {notice && <div className="message" role="status"><CircleCheck size={18}/>{notice}</div>}
      {!error && <><nav aria-label="Review status">
        {groups.map(([value, label, Icon]) =>
          <button key={value} className={'stat ' + value} aria-pressed={group === value} disabled={busy}
            onClick={() => { select(null); setGroup(value); }}>
            <span><Icon size={17}/>{label}</span><strong>{busy && !rows.length ? '–' : filterRows(rows, value).length}</strong>
          </button>)}
      </nav>
      <div className="layout">
        <section className="card">
          <div className="line toolbar"><h2>Queue <small>{visible.length}</small></h2>
            <label><ListFilter size={16}/>
              <select aria-label="Review direction" value={direction} disabled={busy}
                onChange={e => { select(null); setDirection(e.target.value); }}>
                <option value="all">Both directions</option>
                {Object.entries(directions).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select></label>
          </div>
          <div className="queue">
            {visible.map(item => {
              const Icon = item.direction === 'driver_to_host' ? CarFront : House;
              return <button key={item.id} disabled={busy} aria-pressed={row.id === item.id}
                onClick={() => {
                  select(item.id);
                  if (window.matchMedia('(max-width: 800px)').matches) panel.current.focus();
                }}>
                <span className="avatar"><Icon size={19}/></span>
                <span className="rowName">{directions[item.direction]}<span><Score row={item}/>{code(item)}</span></span>
                <Status row={item}/><ChevronRight size={17}/>
              </button>;
            })}
            {!visible.length && <p className="placeholder">{busy ? 'Loading reviews…' : 'No matching reviews.'}</p>}
          </div>
        </section>
        <section className="card detail" ref={panel} tabIndex={-1} aria-label="Review details">
          {row ? <Details row={row} comment={comment} inspect={inspect} choose={setAction} busy={busy} hide={hide}/> :
            <p className="placeholder">{busy ? 'Loading details…' : 'Change a filter to see more reviews.'}</p>}
        </section>
      </div></>}
      {action && row && <Confirm row={row} action={action} cancel={() => setAction(null)} accept={accept}/>}
      <span className="sr" role="status">{busy ? 'Updating reviews' : ''}</span>
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<Desk/>);
