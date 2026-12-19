import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, CarFront, Check, ChevronRight, CircleCheck, Gauge, House, ImagePlus, LockKeyhole,
  MessageSquareText, Paperclip, PlugZap, Plus, ReceiptText, RefreshCw, Send, ShieldCheck, X, Zap } from 'lucide-react';
import { topics, states, outcomes, parseDirectory, parseDetail, cleanText, availableTopics,
  validateFile, photo, checkReceipt, safeMessage } from './disputeView.js';
import './Disputes.css';

function tabKey() {
  const k = 'watthood.disputes.preview';
  const fragment = location.hash.slice(1);
  if (fragment) history.replaceState(null, '', location.pathname);
  const valid = /^[a-f0-9]{64}$/.test(fragment);
  try {
    if (fragment) sessionStorage.removeItem(k);
    if (valid) sessionStorage.setItem(k, fragment);
    return sessionStorage.getItem(k);
  } catch { return valid ? fragment : null; }
}
const handle = tabKey();
async function send(path, body) {
  if (!handle) throw { status: 401 };
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + handle, 'X-WattHood-Dispute': '1',
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(45000)
  });
  if (!response.ok) throw { status: response.status };
  const result = await response.json();
  if (result.success !== true) throw new Error();
  return result.data;
}
const date = s => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric',
  timeZone: 'Asia/Kolkata' }).format(new Date(s));
const title = row => row.status === 'invited' ? 'Response requested' : topics[row.category];
const icons = { meter: Gauge, booking: CarFront, conduct: ShieldCheck, charger_access: PlugZap,
  billing: ReceiptText, safety: ShieldCheck };
const refCode = row => '#' + row.id.slice(-6).toUpperCase();
const newKey = () => crypto.randomUUID().replaceAll('-', '');
function Badge({ row }) {
  return <span className={'badge ' + row.status}>{row.status === 'invited' && row.sent ? 'Replied' : states[row.status]}</span>;
}

function Composer({ profile, row, detail, busy, setBusy, onDone, onCancel, expire }) {
  const [booking, setBooking] = useState(profile.bookings[0].id);
  const allowed = availableTopics(profile.cases, booking);
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [image, setImage] = useState(null);
  const [error, setError] = useState('');
  const fileInput = useRef(null), requestId = useRef(null), lock = useRef(false);
  const max = row ? 1000 : 2000;
  const length = [...text.trim().normalize('NFC')].length;
  let clean;
  try { clean = cleanText(text, max); } catch { clean = ''; }
  const valid = clean && (row ? detail.remaining > 0 : allowed.includes(topic));
  function edit() { setError(''); requestId.current = null; }
  async function attach(file) {
    if (busy || lock.current) return;
    lock.current = true;
    setBusy(true);
    edit();
    setImage(null);
    try {
      let data;
      if (file) {
        validateFile(file.type, file.size);
        const url = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        data = { contentType: file.type, base64: url.split(',')[1] };
      } else data = await send('/preview/sample');
      setImage(photo(data));
    } catch (e) {
      if (e.status === 401) expire();
      else setError(e.status ? safeMessage(e) : 'Choose a valid JPEG or PNG up to 3 MiB.');
    } finally { lock.current = false; setBusy(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if (!valid || busy || lock.current) return;
    setBusy(true);
    lock.current = true;
    setError('');
    try {
      requestId.current ??= newKey();
      const path = row ? '/api/v1/disputes/' + row.id + '/responses' : '/api/v1/bookings/' + booking + '/disputes';
      const input = row ? { text: clean, revision: detail.revision, ...(image ? { image } : {}) }
        : { description: clean, category: topic };
      const receipt = await send(path, { ...input, requestId: requestId.current });
      const id = checkReceipt(receipt, row ? null : topic, Boolean(image));
      await onDone(row ? row.id : id, row ? 'Response received' : 'Case submitted');
    } catch (e) {
      if (e.status === 401) expire();
      else setError(safeMessage(e));
    } finally { lock.current = false; setBusy(false); }
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      {!row && <>
        <label htmlFor="booking">Charging session</label>
        <select id="booking" value={booking} onChange={e => { edit(); setBooking(e.target.value); setTopic(''); }}>
          {profile.bookings.map(b => <option key={b.id} value={b.id}>{b.station} · {date(b.endedAt)}</option>)}
        </select>
        <label htmlFor="topic">What happened?</label>
        <select id="topic" value={topic} onChange={e => { edit(); setTopic(e.target.value); }}>
          <option value="">Select a topic</option>
          {Object.keys(topics).map(t => <option key={t} value={t} disabled={!allowed.includes(t)}>
            {topics[t]}{allowed.includes(t) ? '' : ' (already filed)'}</option>)}
        </select>
        {topic === 'safety' && <p className="alert">For immediate danger, contact local emergency services. This preview cannot send help.</p>}
      </>}
      <div className="line"><label htmlFor={row ? 'response' : 'description'}>{row ? 'Your response' : 'Description'}</label>
        <small className={length > max ? 'alert' : ''}>{length} / {max}</small></div>
      <textarea id={row ? 'response' : 'description'} rows="4" value={text} onChange={e => { edit(); setText(e.target.value); }}
        placeholder={row ? 'Share details that could help the investigator…' : 'Describe the issue with this session…'}/>
      {!clean && text.length > 0 && <small className="alert">{length > max ? 'Shorten your message.' : 'Enter visible text without unsupported characters.'}</small>}
      {row ? <>
        {image ? <div className="attachment">
          <img alt="Selected evidence" src={'data:' + image.contentType + ';base64,' + image.base64}/>
          <span>Photo attached<small>Ready to send</small></span>
          <button type="button" className="icon" aria-label="Remove photo" onClick={() => { edit(); setImage(null); }}><X/></button>
        </div> : <div className="attach">
          <input type="file" ref={fileInput} hidden accept="image/jpeg,image/png" onChange={e => {
            const file = e.target.files[0]; e.target.value = ''; if (file) attach(file);
          }}/>
          <button type="button" className="secondary" onClick={() => fileInput.current.click()}><Paperclip/>Attach photo</button>
          <button type="button" className="link" onClick={() => attach(null)}><ImagePlus/>Use sample</button>
          <small>JPEG or PNG · 3 MiB max</small>
        </div>}
      </> : <p className="hint">Use test details only. You can attach a photo in a response after opening the case.</p>}
      {error && <p role="alert" className="alert">{error}</p>}
      <div className="actions">{row ? <small><LockKeyhole/>Only the assigned investigator can read your response.</small>
        : <button className="secondary" type="button" onClick={onCancel}>Cancel</button>}
        <button className="primary" disabled={!valid}><Send/>{row ? 'Send response' : 'Submit case'}</button>
      </div>
    </fieldset>
  </form>;
}

function Detail({ row, booking, detail, ...props }) {
  const closed = detail.status === 'resolved', invited = detail.status === 'invited';
  const stages = ['Submitted', 'In review', 'Resolved'];
  const step = closed ? 2 : detail.status === 'investigating' ? 1 : 0;
  return <>
    <div className="banner">
      <small>CASE {refCode(row)}</small><h2>{title(row)}</h2>
      <span>{booking.station} · {date(booking.endedAt)}</span>
    </div>
    <div className="body">
      {invited ? <div className="notice"><MessageSquareText/><p>The investigator invited you to share your account of this session. Other participants’ submissions stay private.</p></div>
        : <ol className="steps" aria-label="Case progress">{stages.map((label, i) =>
          <li key={label} className={i <= step ? 'active' : ''} aria-current={i === step ? 'step' : undefined}>
            <i>{i < step || closed ? <Check/> : i + 1}</i>{i === 0 && detail.status === 'assigned' ? 'Assigned' : label}
          </li>)}</ol>}
      {closed ? <div className="outcome"><CircleCheck/><h3>{outcomes[detail.outcome]}</h3>
        <p>This case is closed. No further responses can be added.</p></div>
        : <>
          <div className="line quota"><span>{row.sent ? row.sent + ' sent' : 'No responses yet'}</span>
            <span>{detail.remaining} of 5 remaining</span></div>
          {detail.remaining ? <Composer row={row} detail={detail} {...props}/> :
            <p>You’ve used all five responses for this case.</p>}
        </>}
    </div>
  </>;
}

function App() {
  const [profile, setProfile] = useState(null), [selected, select] = useState(null);
  const [detail, setDetail] = useState(null), [filter, filterBy] = useState('All');
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const modal = useRef(null), panel = useRef(null);
  const disabled = busy || loading;
  function expire() {
    setProfile(null); setDetail(null); setCreating(false); setNotice(''); setError(safeMessage({ status: 401 }));
  }
  async function load(id, refresh = true, success = '') {
    setLoading(true); setDetail(null); setError(''); setNotice(success);
    try {
      const data = refresh ? parseDirectory(await send('/preview/me')) : profile;
      const row = data.cases.find(item => item.id === id) ?? data.cases[0];
      setProfile(data); select(row?.id);
      if (row) {
        const path = '/api/v1/disputes/' + row.id;
        const state = row.status === 'invited' ? null : await send(path);
        const window = await send(path + '/response-window');
        setDetail(parseDetail(row, window, state));
      }
    } catch (e) {
      if ([401,403].includes(e.status)) expire();
      else setError(safeMessage(e));
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => { if (creating) modal.current?.showModal(); }, [creating]);
  function focusCase() {
    if (matchMedia('(max-width: 820px)').matches) panel.current?.scrollIntoView({ block: 'start' });
  }
  function done(id, message) {
    setCreating(false); filterBy('All');
    focusCase();
    return load(id, true, message + ' · ' + refCode({ id }));
  }
  const row = profile?.cases.find(item => item.id === selected);
  const list = profile?.cases.filter(item => filter === 'All' || (filter === 'Resolved') === (item.status === 'resolved'));
  const Role = profile?.role === 'host' ? House : CarFront;
  const shared = { profile, busy: disabled, setBusy, onDone: done, expire };
  return <>
    <header><div className="wrap line">
      <div className="brand"><i><Zap/></i>WattHood</div>
      <div className="identity"><span>Test preview</span>{profile && <b><Role/>{profile.role}</b>}</div>
    </div></header>
    <main className="wrap">
      <div className="intro line">
        <div><h1>Reports &amp; disputes</h1><p>Track your cases and share evidence privately.</p></div>
        <button className="primary" onClick={() => setCreating(true)} disabled={!profile || disabled}><Plus/>New case</button>
      </div>
      {!profile && <div className="panel fallback" role="status">{error || 'Loading your cases…'}
        {error && <button className="secondary" disabled={disabled} onClick={() => load()}>Retry</button>}</div>}
      {profile && <div className="layout">
        <section className="panel inbox" id="cases">
          <div className="line"><h2>My cases <span>{profile.cases.length}</span></h2>
            <button className="icon" aria-label="Refresh cases" disabled={disabled} onClick={() => load(selected)}><RefreshCw/></button></div>
          <div className="filters">{['All','Active','Resolved'].map(f =>
            <button key={f} aria-pressed={filter === f} disabled={disabled} onClick={() => {
              filterBy(f);
              const first = profile.cases.find(c => f === 'All' || (f === 'Resolved') === (c.status === 'resolved'));
              if (!first) { select(null); setNotice(''); setError(''); setDetail(null); }
              else if (f !== 'All' && (f === 'Resolved') !== (row?.status === 'resolved') || !row) load(first.id, false);
            }}>{f}</button>)}</div>
          {!list.length && <p className="empty">No cases in this view.</p>}
          {list.map(item => {
            const Icon = icons[item.category] ?? MessageSquareText;
            return <button key={item.id} className="case" disabled={disabled} aria-pressed={selected === item.id}
              onClick={() => { if (selected !== item.id) load(item.id, false); focusCase(); }}>
              <span className="tile"><Icon/></span>
              <span className="summary"><strong>{title(item)}</strong>
                <small>{profile.bookings.find(b => b.id === item.bookingId).station} · {refCode(item)}</small><Badge row={item}/></span>
              <ChevronRight/>
            </button>;
          })}
        </section>
        <section className="panel detail" ref={panel} aria-label="Selected case" aria-busy={loading}>
          <a className="back" href="#cases" onClick={e => {
            e.preventDefault(); document.getElementById('cases').scrollIntoView();
          }}><ArrowLeft/>My cases</a>
          {notice && <div className="receipt" role="status"><CircleCheck/>{notice}</div>}
          {error ? <div className="fallback" role="alert">{error}<button className="secondary" disabled={disabled}
            onClick={() => load(selected)}>Refresh</button></div> :
            detail && row ? <Detail key={row.id} row={row} detail={detail}
              booking={profile.bookings.find(b => b.id === row.bookingId)} {...shared}/> :
            <div className="fallback" role="status">{loading ? 'Loading case…' : 'Select a case to see its progress.'}</div>}
        </section>
      </div>}
      <footer><ShieldCheck/>Local preview · Use synthetic details and photos only.</footer>
    </main>
    {creating && <dialog ref={modal} aria-labelledby="new-title" onCancel={e => {
      e.preventDefault(); if (!disabled) setCreating(false);
    }}><div className="line"><h2 id="new-title">New case</h2>
      <button className="icon" aria-label="Close" disabled={disabled} onClick={() => setCreating(false)}><X/></button></div>
      <Composer {...shared} onCancel={() => setCreating(false)}/></dialog>}
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
