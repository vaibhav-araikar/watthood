import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Zap, ShieldCheck, Users, Inbox, CircleCheck, UserRoundCheck, UserRoundPlus, ArrowRight,
  LockKeyhole, Clock3, ListChecks, Gauge, ShieldAlert, ReceiptText, PlugZap, CalendarDays, History,
  Image, Eye, ChevronRight, RefreshCw, Check, Send, ArrowLeft, FileText } from 'lucide-react';
import { topics, states, decisions, events, queueView, inFilter, allowedActions, parseInspection,
  responseView, readyToResolve, decisionInput, deskError } from './disputeDesk.js';
import './DisputeDesk.css';

const base = '/api/v1/admin/disputes/';
const short = row => '#' + row.id.slice(-6).toUpperCase();
const when = value => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: '2-digit',
  minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(value));
const icons = { meter: Gauge, billing: ReceiptText, safety: ShieldAlert, booking: CalendarDays, conduct: Users, charger_access: PlugZap };
const filters = [['all','All cases',Inbox], ['opened','Unassigned',Clock3], ['mine','My active cases',UserRoundCheck],
  ['resolved','Resolved',CircleCheck]];

function previewKey() {
  const k = 'watthood.disputes.desk', hash = location.hash.slice(1);
  if (hash) history.replaceState(null, '', location.pathname);
  const valid = /^[a-f0-9]{64}$/.test(hash);
  try {
    if (hash) sessionStorage.removeItem(k);
    if (valid) sessionStorage.setItem(k, hash);
    return sessionStorage.getItem(k);
  } catch { return valid ? hash : null; }
}
const handle = previewKey();
async function request(path, body) {
  if (!handle) throw { status: 401 };
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', credentials: 'omit',
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(45000),
    headers: { 'X-WattHood-Dispute': '1', Authorization: 'Bearer ' + handle,
      ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!response.ok) throw { status: response.status };
  const result = await response.json();
  if (result.success !== true) throw new Error();
  return result.data;
}

function Badge({ row }) {
  return <span className={'badge ' + row.status}>{states[row.status]}</span>;
}
function Timeline({ row }) {
  return <ol className="history">{[...row.history].reverse().map((event, i) =>
    <li key={i}><i/><div><strong>{events[event.action]}{event.target ? ' to ' + event.target : ''}</strong>
      <small>{event.actor} · Revision {event.revision}</small></div><time>{when(event.at)}</time></li>)}</ol>;
}

function Resolution({ row, act, busy }) {
  const [outcome, choose] = useState(''), [finding, write] = useState('');
  const modal = useRef(null);
  let data;
  try { data = decisionInput(outcome, finding); } catch { data = null; }
  return <section className="resolve"><h3>Resolution</h3>
    <label htmlFor="decision">Outcome</label>
    <select id="decision" value={outcome} disabled={busy} onChange={e => choose(e.target.value)}>
      <option value="">Choose an outcome</option>
      {Object.entries(decisions).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select>
    <div className="line"><label htmlFor="finding">Private finding</label>
      <small>{[...finding.trim().normalize('NFC')].length} / 1000</small></div>
    <textarea id="finding" rows="3" disabled={busy} placeholder="Explain how the evidence supports this outcome…"
      value={finding} onChange={e => write(e.target.value)}/>
    {outcome && finding && !data && <p role="alert">Enter up to 1,000 visible characters without control codes.</p>}
    <button className="primary" disabled={!data || busy} onClick={() => modal.current.showModal()}>Resolve case <ArrowRight/></button>
    <dialog ref={modal} aria-labelledby="confirm-title">
      <h2 id="confirm-title">Resolve case {short(row)}?</h2>
      <p>Outcome · <b>{decisions[outcome]}</b></p>
      <p>This closes the case to further responses, even if an invitation is outstanding. No payment or account action will occur.</p>
      <div className="line"><button className="secondary" onClick={() => modal.current.close()}>Cancel</button>
        <button className="primary" disabled={!data || busy} onClick={() => {
          modal.current.close(); act('resolve', data);
        }}>Confirm resolution</button></div>
    </dialog>
  </section>;
}

function Investigation({ queue, row, busy, act, inspect, invite, read, review, opened, content, hide }) {
  const access = allowedActions(row, queue);
  const [target, setTarget] = useState('');
  const mine = row.owner === queue.self;
  const invited = row.history.some(e => e.action === 'invite' && e.revision === row.revision);
  const ready = readyToResolve(row, queue.self, review, opened);
  const closed = row.status === 'resolved';
  const action = access.claim ? ['Claim case', () => act('claim')] :
    access.investigate ? ['Start investigation', () => act('investigate')] :
      access.inspect ? ['Inspect case', inspect] : null;
  const explanation = access.claim ? 'Claim this case to start an investigation. The report and attachments stay private until inspection.' :
    access.investigate ? 'Start your investigation to unlock the inspection step.' :
      access.inspect ? 'Open the report to review responses and attachments. Each inspection is recorded in the audit history.' :
        'Only the assigned investigator can inspect the report, open responses and resolve this case.';
  return <>
    {closed ? <div className="empty"><CircleCheck className="big"/><h3>{decisions[row.outcome]}</h3>
      <p>This case is closed. You can review its audit history.</p></div> :
      !review ? <div className="empty">
        <div className="art"><div><FileText/><span><ShieldCheck/></span></div></div>
        <h3>{access.claim ? 'Ready for assignment' : mine ? 'Assigned to you' : 'Assigned to ' + row.owner}</h3>
        <p>{explanation}</p>
        {action && <button className="primary" disabled={busy} onClick={action[1]}>{action[0]} <ArrowRight/></button>}
      </div> :
      <div className="review">
        <div className="line"><h3>Private report</h3><button className="quiet" disabled={busy} onClick={hide}><LockKeyhole/>Hide details</button></div>
        <p className="prose">{review.description}</p>
        {access.invite && <button disabled={busy} className="secondary" onClick={invite}><Send/>Invite participant</button>}
        {invited && <p className="green">Invitation recorded for this revision.</p>}
        <div className="line section"><h3>Responses</h3><small>{opened.length} of {review.entries.length} inspected</small></div>
        {!review.entries.length && <p>No responses submitted.</p>}
        {review.entries.map((entry, i) => <div key={entry.id} className="entry">
          <button disabled={busy} onClick={() => read(entry)} aria-expanded={entry.id === content?.id}>
            {entry.hasImage ? <Image/> : <FileText/>}
            {entry.side === 'reporter' ? 'Reporter' : 'Respondent'} · Response {i + 1}
            {opened.includes(entry.id) ? <Check className="green"/> : <Eye/>}
          </button>
          {entry.id === content?.id && <div className="evidence"><p className="prose">{content.text}</p>
            {content.src && <img src={content.src} alt="Private evidence for selected response"/>}</div>}
        </div>)}
        {ready ? <Resolution row={row} busy={busy} act={act}/> :
          <p className="muted"><LockKeyhole/> Inspect each response before resolving this case.</p>}
      </div>}
    {access.assign.length > 0 && <div className="assignment">
      <label htmlFor="assignee">{row.owner ? 'Reassign case' : 'Assign case'}</label>
      <div className="line"><select id="assignee" value={target} disabled={busy} onChange={e => setTarget(e.target.value)}>
        <option value="">Select a desk</option>
        {access.assign.map(t => <option key={t.id} value={t.id}>{t.alias}</option>)}</select>
        <button className="secondary" disabled={busy || !access.assign.some(t => t.id === target)}
          onClick={() => act('assign', { assigneeId: target })}><UserRoundPlus/>Assign</button></div>
      {row.owner && <small>Reassignment ends current invitations and requires fresh inspection.</small>}
    </div>}
  </>;
}

function App() {
  const [queue, setQueue] = useState(null), [selected, select] = useState(null);
  const [filter, setFilter] = useState('all'), [audit, showAudit] = useState(false);
  const [review, setReview] = useState(null), [content, setContent] = useState(null), [opened, mark] = useState([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, notify] = useState('');
  const lock = useRef(false), epoch = useRef(0), detail = useRef(null);
  const matches = (data, f) => data.items.filter(r => inFilter(r, f, data.self));
  const rows = queue ? matches(queue, filter) : [];
  const row = rows.find(r => r.id === selected) ?? rows[0];
  function hide() {
    epoch.current++;
    setReview(null); setContent(null); mark([]);
  }
  function change(id, f = filter) {
    hide(); select(id); setFilter(f); showAudit(false); notify(''); setError('');
  }
  async function run(work) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); notify('');
    const current = epoch.current;
    try { await work(() => current === epoch.current && !document.hidden); }
    catch (e) {
      hide();
      if ([401,403].includes(e?.status)) setQueue(null);
      setError(deskError(e));
    } finally { lock.current = false; setBusy(false); }
  }
  const fetchQueue = async () => queueView(await request('queue'));
  function refresh() {
    if (lock.current) return;
    hide();
    run(async () => {
      const next = await fetchQueue();
      setQueue(next);
    });
  }
  useEffect(() => {
    refresh();
    function visibility() {
      if (document.hidden) hide();
      else refresh();
    }
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
    };
  }, []);
  useEffect(() => {
    if (!review) return;
    const expiry = setTimeout(() => { hide(); notify('Reopen this case to renew your inspection.'); }, 14 * 60000);
    const timer = setInterval(async () => {
      if (lock.current || document.hidden) return;
      const stamp = epoch.current;
      try {
        const next = await fetchQueue();
        if (stamp !== epoch.current || lock.current) return;
        const updated = next.items.find(r => r.id === review.id);
        if (!updated || next.self !== queue.self || updated.owner !== next.self ||
            updated.revision !== review.revision || updated.history.filter(e => e.action === 'respond').length !== review.entries.length) {
          hide(); setQueue(next); notify('The case changed. Inspect it again before continuing.');
        }
      } catch {
        if (stamp === epoch.current && !lock.current) { hide(); setQueue(null); setError('Refresh to verify access.'); }
      }
    }, 20000);
    return () => { clearInterval(timer); clearTimeout(expiry); };
  }, [review]);
  function act(action, extra = {}) {
    run(async () => {
      const receipt = await request(row.id + '/actions', { action, requestId: crypto.randomUUID().replaceAll('-', ''),
        revision: row.revision, ...extra });
      if (receipt.id !== row.id || receipt.revision !== row.revision + 1) throw new Error();
      hide();
      const next = await fetchQueue();
      change(row.id, 'all'); setQueue(next); notify(events[action] + ' · ' + short(row));
    });
  }
  function inspect() {
    run(async current => {
      const revision = { revision: row.revision };
      const record = await request(row.id + '/inspect', revision);
      const entries = await request(row.id + '/responses/list', revision);
      const next = await fetchQueue();
      const latest = next.items.find(r => r.id === row.id);
      if (!current()) return;
      if (latest?.owner !== next.self || latest.revision !== row.revision ||
          latest.history.filter(e => e.action === 'respond').length !== entries.length) throw { status: 409 };
      setReview(parseInspection(row, record, entries)); setQueue(next);
    });
  }
  function invite() {
    run(async current => {
      const receipt = await request(row.id + '/invite', { revision: row.revision });
      if (!receipt.invited || receipt.revision !== row.revision) throw new Error();
      const next = await fetchQueue();
      if (!current()) return;
      const latest = next.items.find(r => r.id === row.id);
      if (latest?.owner !== next.self || latest.revision !== row.revision) throw { status: 409 };
      setQueue(next);
    });
  }
  function read(entry) {
    if (content?.id === entry.id) { setContent(null); return; }
    run(async current => {
      const data = await request(row.id + '/responses/' + entry.id + '/inspect', { revision: row.revision });
      const next = await fetchQueue();
      if (!current()) return;
      const latest = next.items.find(r => r.id === row.id);
      if (latest?.owner !== next.self || latest.revision !== row.revision ||
          latest.history.filter(e => e.action === 'respond').length !== review.entries.length) throw { status: 409 };
      setContent(responseView(entry, data)); mark(old => [...new Set([...old, entry.id])]); setQueue(next);
    });
  }
  return <>
    <header><div className="wrap line">
      <div className="brand"><i><Zap/></i>WattHood <span>Admin</span></div>
      <div className="identity"><ShieldCheck/>{queue?.self ?? 'Private desk'}</div>
    </div></header>
    <main className="wrap">
      <div className="line intro"><div><h1>Case management</h1><p>Investigate reports and resolve charging disputes.</p></div>
        <button className="secondary" onClick={refresh} disabled={busy}><RefreshCw className={busy ? 'spin' : ''}/>Refresh</button></div>
      {error && <div role="alert" className="error">{error}</div>}
      {!queue && !error && <p role="status">Loading the case queue…</p>}
      {queue && <>
        <div className="counts">{filters.map(([f,label,Icon]) =>
          <button className={f} key={f} disabled={busy} aria-pressed={filter === f} onClick={() => change(null, f)}>
            <i><Icon/></i><span>{label}<strong>{matches(queue, f).length}</strong></span>
          </button>)}</div>
        <div className="layout">
          <section className="panel queue" id="queue"><div className="line"><h2>Case queue</h2><small>{rows.length} shown</small></div>
            {rows.map(item => {
              const Icon = icons[item.category];
              return <button key={item.id} className="item" disabled={busy} aria-pressed={row?.id === item.id} onClick={() => {
                if (item.id !== row?.id) change(item.id);
                if (matchMedia('(max-width: 800px)').matches) detail.current.scrollIntoView();
              }}>
                <i><Icon/></i><span><strong>{topics[item.category]}</strong><small>{short(item)} · {item.owner === queue.self ? 'You' : item.owner ?? 'No owner'}</small></span>
                <Badge row={item}/><ChevronRight/>
              </button>;
            })}
            {!rows.length && <p className="blank">No cases match this filter.</p>}
          </section>
          <section ref={detail} className="panel detail" aria-label="Selected case" aria-busy={busy}>
            <button className="back" onClick={() => document.getElementById('queue').scrollIntoView()}><ArrowLeft/>Case queue</button>
            {notice && <div role="status" className="notice"><CircleCheck/>{notice}</div>}
            {row ? <>
              <div className="heading"><div className="line"><small>{row.kind} {short(row)}</small><Badge row={row}/></div>
                <h2>{topics[row.category]}</h2><p>Opened {when(row.createdAt)} IST <span>·</span> Revision {row.revision}</p>
              </div>
              <div className="tabs">
                <button disabled={busy} aria-pressed={!audit} onClick={() => showAudit(false)}><ListChecks/>Investigation</button>
                <button disabled={busy} aria-pressed={audit} onClick={() => { hide(); showAudit(true); }}><History/>Audit history <span>{row.history.length}</span></button>
              </div>
              {audit ? <Timeline row={row}/> :
                <Investigation key={row.id + row.revision} {...{ queue, row, busy, act, inspect, invite, read, review, opened, content, hide }}/>}
            </> : <p className="blank">Choose another filter to see case details.</p>}
          </section>
        </div>
      </>}
      <footer><LockKeyhole/>Local preview · Synthetic cases only · Times in IST</footer>
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
