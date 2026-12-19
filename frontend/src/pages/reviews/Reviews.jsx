import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, CalendarDays, CarFront, Check, CheckCircle2, Clock3, Flag, House,
  LockKeyhole, RefreshCw, ShieldCheck, Star, X, Zap } from 'lucide-react';
import { labels, reasons, reviewPayload, reportPayload, parseProfile, parseRating, parsePage,
  safeError, validReceipt } from './reviewView.js';
import './Reviews.css';

function tabKey() {
  const storage = 'watthood.review.preview';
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
const date = value => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata',
  day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));

function Stars({ score }) {
  const prefix = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return <span className="stars" role="img" aria-label={score ? score + ' out of 5 stars' : 'Unrated'}>
    {[1,2,3,4,5].map(n => {
      const fraction = Math.max(0, Math.min(1, score - n + 1));
      if (fraction === 0 || fraction === 1) {
        return <Star key={n} size={17} className={fraction ? '' : 'dim'}/>;
      }
      const clip = prefix + '-' + n;
      return <svg key={n} width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
        <defs><clipPath id={clip}><rect width={24 * fraction} height="24"/></clipPath></defs>
        <Star className="dim" size={24}/><g clipPath={'url(#' + clip + ')'}><Star size={24}/></g>
      </svg>;
    })}
  </span>;
}
function Rate({ role, session, disabled, submit }) {
  const [value, setValue] = useState(0);
  const [hover, setHover] = useState(0);
  const [text, setText] = useState('');
  const target = role === 'driver' ? 'host' : 'driver';
  const length = [...text.normalize('NFC')].length;
  let body;
  try { body = reviewPayload(value, text); } catch { body = null; }
  return <section className="card compose">
    <div className="scene"><span><CheckCircle2 size={14}/> Completed</span></div>
    <div className="pad">
      <h2>{session.station}</h2>
      <div className="meta"><CalendarDays size={15}/>{date(session.endedAt)}<i/><Zap size={15}/>{session.wh / 1000} kWh</div>
      {session.rating ? <div className="done">
        <CheckCircle2 size={34}/><h3>Review submitted</h3>
        <Stars score={session.rating}/><p>Your review is awaiting moderation. It will count toward the {target}’s rating once published.</p>
      </div> : <form onSubmit={e => { e.preventDefault(); if (body && !disabled) submit(body); }}>
        <fieldset disabled={disabled}>
          <legend>Rate your {target}</legend>
          <div className="choose" onKeyDown={() => setHover(0)} onPointerLeave={() => setHover(0)}>
            {[1,2,3,4,5].map(n => <label key={n} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(n); }}>
              <input type="radio" name="stars" value={n} checked={value === n}
                aria-label={n + (n === 1 ? ' star' : ' stars')} onChange={() => setValue(n)}/>
              <Star size={33} strokeWidth={1.65} className={n <= (hover || value) ? 'filled' : ''}/>
            </label>)}
            <span aria-live="polite">{labels[hover || value]}</span>
          </div>
          <div className="field"><label htmlFor="comment">Comment <span>(optional)</span></label>
            <small className={length > 500 ? 'bad' : ''}>{length}/500</small></div>
          <textarea id="comment" rows="3" placeholder="What went well? What could improve?" value={text}
            aria-describedby="hint" onChange={e => setText(e.target.value)}/>
          <small id="hint">{length > 500 ? 'Shorten your comment to 500 characters.' :
            value && !body ? 'Remove unsupported characters.' : 'Leave out names, addresses and contact details.'}</small>
          <button className="primary" disabled={!body}>Submit review <ArrowRight size={18}/></button>
        </fieldset>
      </form>}
    </div>
  </section>;
}

function Report({ row, cancel, confirm, disabled }) {
  const ref = useRef(null);
  const [reason, setReason] = useState('');
  useEffect(() => { const el = ref.current; el.showModal(); return () => el.close(); }, []);
  return <dialog ref={ref} aria-labelledby="report-title" onCancel={e => { e.preventDefault(); if (!disabled) cancel(); }}>
    <div className="row"><h2 id="report-title">Report rating</h2>
      <button className="icon" disabled={disabled} onClick={cancel} aria-label="Close report"><X size={20}/></button></div>
    <p>Rating #{row.id.slice(-6).toUpperCase()} will be excluded from your average while it’s under review. You can report it once.</p>
    <label htmlFor="reason">Reason</label>
    <select id="reason" value={reason} onChange={e => setReason(e.target.value)} disabled={disabled}>
      <option value="">Select a reason</option>
      {Object.entries(reasons).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
    <div className="actions"><button onClick={cancel} disabled={disabled}>Cancel</button>
      <button className="primary" disabled={!reason || disabled} onClick={() => confirm(reason)}>Send report</button></div>
  </dialog>;
}

function History({ data, disabled, report, loadMore }) {
  const [sent, setSent] = useState(false);
  const { profile, score, page } = data;
  const source = profile.role === 'driver' ? 'host' : 'driver';
  const mine = profile.sessions.filter(s => s.rating);
  return <div className="right">
    <section className="card pad summary">
      <div><h2>Your rating</h2>
        <div className="score">{score.count ? score.average.toFixed(1) : '—'}<span>/ 5</span></div>
      </div>
      <div className="scoreDetail"><Stars score={score.average ?? 0}/>
        <p>{score.count ? score.count + ' published rating' + (score.count === 1 ? '' : 's') : 'No ratings yet'}</p>
      </div>
    </section>
    <section className="card pad history">
      <h2>Review history</h2>
      <div className="tabs">
        <button aria-pressed={!sent} onClick={() => setSent(false)}>Received <span>{score.count}</span></button>
        <button aria-pressed={sent} onClick={() => setSent(true)}>Sent <span>{mine.length}</span></button>
      </div>
      {sent ? mine.map(item => <div className="item" key={item.station}>
        <div><strong>{item.station}</strong><small>{date(item.endedAt)}</small></div>
        <div className="end"><Stars score={item.rating}/><small>{item.state === 'pending' ?
          <><Clock3 size={12}/>Pending</> : <><Check size={12}/>Published</>}</small></div>
      </div>) : <>
        {page.items.map(row => <div className="item" key={row.id}>
          <div><strong>From a {source}</strong><small>Rating #{row.id.slice(-6).toUpperCase()}</small></div>
          <Stars score={row.rating}/>
          <button disabled={disabled} className="icon" onClick={() => report(row)}
            aria-label={'Report rating ' + row.id.slice(-6)} title="Report rating"><Flag size={17}/></button>
        </div>)}
        {!page.items.length && <p>Published ratings from {source}s will appear here.</p>}
        {page.next && <button disabled={disabled} className="more" onClick={loadMore}>Load more</button>}
      </>}
      <div className="note"><LockKeyhole size={15}/>{sent ? 'Only published reviews affect ratings.' : 'Names and comments stay private.'}</div>
    </section>
  </div>;
}

function Reviews() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [report, setReport] = useState(null);
  const running = useRef(false);
  async function load() {
    const profile = parseProfile(await send('/preview/me'));
    const [score, page] = await Promise.all(['rating','received'].map(path =>
      send('/api/v1/reviews/' + path + '?direction=' + profile.direction)));
    setData({ profile, score: parseRating(score), page: parsePage(page) });
  }
  async function run(work) {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(''); setNotice('');
    try { await work(); }
    catch (e) {
      setReport(null);
      if ([401,403].includes(e.status)) setData(null);
      setError(safeError(e));
    } finally { running.current = false; setBusy(false); }
  }
  useEffect(() => { run(load); }, []);
  const role = data?.profile.role;
  function submit(body) {
    run(async () => {
      const receipt = await send('/api/v1/charging-sessions/' + data.profile.sessionId + '/reviews', body);
      if (!validReceipt(receipt)) throw new Error();
      setData(prev => {
        const sessions = [...prev.profile.sessions];
        sessions[0] = { ...sessions[0], rating: body.rating, state: 'pending' };
        return { ...prev, profile: { ...prev.profile, sessions } };
      });
      setNotice('Review submitted. You can find it in Sent.');
      await load();
    });
  }
  function confirm(reason) {
    run(async () => {
      const receipt = await send('/api/v1/reviews/' + report.id + '/report', reportPayload(report, reason));
      if (receipt.accepted !== true || typeof receipt.replayed !== 'boolean') throw new Error();
      setReport(null); setNotice('Report received. The rating is under review.');
      await load();
    });
  }
  function more() {
    run(async () => {
      const before = data.page.next;
      const next = parsePage(await send('/api/v1/reviews/received?direction=' + data.profile.direction + '&before=' + before), before);
      setData({ ...data, page: { items: [...data.page.items, ...next.items], next: next.next } });
    });
  }
  return <>
    <header><div className="wrap row"><div className="brand"><span><Zap size={21} strokeWidth={2.7}/></span>WattHood</div>
      <div className="role">{role === 'host' ? <House size={16}/> : <CarFront size={17}/>}
        {role === 'host' ? 'Host' : role === 'driver' ? 'Driver' : 'Local'} preview</div>
    </div></header>
    <main className="wrap">
      <div className="row intro"><div><h1>Reviews</h1>
        <p>Rate your latest session and track feedback from {role === 'host' ? 'drivers' : role === 'driver' ? 'hosts' : 'others'}.</p></div>
        <button className="refresh" aria-label="Refresh reviews" disabled={busy} onClick={() => run(load)}>
          <RefreshCw size={16}/><span>Refresh</span></button></div>
      {notice && <div className="message" role="status">{notice}</div>}
      {error && <div className="message bad" role="alert">{error}</div>}
      {data ? <div className="grid" aria-busy={busy}>
        <Rate role={role} session={data.profile.sessions[0]} submit={submit} disabled={busy}/>
        <History data={data} report={setReport} loadMore={more} disabled={busy}/>
      </div> : busy && <p role="status">Loading reviews…</p>}
      <footer><ShieldCheck size={16}/>Test sessions only. Nothing here is public.</footer>
      {report && <Report row={report} disabled={busy} confirm={confirm} cancel={() => setReport(null)}/>}
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<Reviews/>);
