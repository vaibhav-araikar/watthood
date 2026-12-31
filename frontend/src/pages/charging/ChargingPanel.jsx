import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, BatteryCharging, Camera, Clock3, ReceiptText, Download, RefreshCw, Zap } from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import { chargingRequest } from '../../utils/authStore.js';
import { uploadKind, validHostToken, validMeterFile } from '../../utils/hostCharging.js';
import { createChargingFlow } from '../../utils/chargingFlow.js';
import { checkReading, energy, elapsed, rupees } from '../../utils/chargingView.js';
import { nextStep, tokenInput } from '../../utils/sessionHandoff.js';
import { filterSuffix } from '../../utils/bookingJourney.js';
import { sessionReceipt } from '../../utils/sessionReceipt.js';
import BookingContact from './BookingContact.jsx';
import './DriverChargingPage.css';

const steps = ['Check-in', 'Setup', 'Charging', 'Final meter', 'Complete'];
const stages = {
  checked_in: [1,'Driver checked in'], awaiting_authorization:[1,'Start authorization'],
  ready_to_start:[1,'Ready to start'], in_progress:[2,'Charging in progress'],
  awaiting_final_verification:[3,'Charging stopped'], completed:[4,'Session complete'],
  disputed:[-1,'Reading disputed'],
};

export default function ChargingPanel({ role }) {
  const { bookingId } = useParams();
  const { user, isVerified, sessionGeneration } = useAuth();
  if (!user?.id || !isVerified || (role === 'host' && user.role !== 'verified_host') ||
      !/^[a-f0-9]{24}$/.test(bookingId || '')) {
    return <main className="wh-charge"><h1>Charging unavailable</h1>
      <Link to={role === 'host' ? '/host/bookings' : '/bookings'}>Back to bookings</Link></main>;
  }
  return <Session key={[role,user.id,sessionGeneration,bookingId].join(':')} role={role} bookingId={bookingId} />;
}

function Session({ role, bookingId }) {
  const [params] = useSearchParams();
  const flow = useRef(null);
  const camera = useRef(null);
  const picker = useRef(null);
  const [selection, setSelection] = useState(null);
  const [view, render] = useState({ phase:'loading' });
  const { data, notice, error, phase } = view;
  const host = role === 'host';
  const busy = ['loading','saving','photo'].includes(phase);
  const s = data?.session;
  const kind = host && uploadKind(data);
  const binding = kind && [s.id,s.revision,kind].join(':');
  useEffect(() => {
    const model = createChargingFlow({ bookingId, role, request:chargingRequest, render });
    flow.current = model;
    const hide = () => { setSelection(null); model.suspend(); };
    const sync = () => document.hidden ? hide() : model.resume();
    const restore = e => { if (e.persisted) sync(); };
    document.addEventListener('visibilitychange',sync);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',restore);
    sync();
    return () => {
      document.removeEventListener('visibilitychange',sync);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',restore);
      model.close();
      flow.current = null;
    };
  }, [bookingId,role]);
  useEffect(() => {
    if (phase === 'error' || (phase === 'ready' && selection && selection.binding !== binding)) setSelection(null);
  },[phase,binding,selection]);
  const run = (op, input) => {
    if (document.hidden || busy) return;
    setSelection(null);
    flow.current?.run(data,op,input);
  };
  const refresh = () => { setSelection(null); flow.current?.refresh(); };
  // Keep the native file chooser mounted while a phone switches to the camera.
  function choose() {
    picker.current = binding;
    camera.current.click();
  }
  function picked(e) {
    const file = e.target.files?.[0];
    if (file && picker.current) setSelection({ file, binding:picker.current });
    picker.current = null;
    e.target.value = '';
  }
  const contact = data && !data.closed && !['awaiting_final_verification','disputed'].includes(s?.status);
  return <main className={'wh-charge' + (host ? ' wh-host-charge' : '')}>
    <header>
      <Link to={host ? '/host/bookings?booking=' + bookingId : '/bookings/' + bookingId + filterSuffix(params.get('status'))}>
        <ArrowLeft size={16} aria-hidden />{host ? 'Host bookings' : 'Booking details'}
      </Link>
      <button disabled={busy} className="wh-charge-refresh" onClick={refresh}><RefreshCw size={16} aria-hidden />Refresh</button>
    </header>
    <div className="wh-charge-brand"><Zap size={16} aria-hidden />WattHood · {host ? 'Host' : 'Driver'}</div>
    <h1>{host ? 'Manage charging' : 'Your charging session'}</h1>
    {host && <input ref={camera} type="file" id="wh-host-photo" accept="image/jpeg,image/png" hidden
      aria-label="EV meter photo" onChange={picked} />}
    {notice && <p className="wh-charge-notice" role="status">{notice}</p>}
    {busy && <p role="status">{phase === 'saving' ? 'Saving…' : phase === 'photo' ? 'Checking photo…' : 'Checking session…'}</p>}
    {error && <div role="alert" className="wh-charge-error"><p>{error}</p><button onClick={refresh}>Retry refresh</button></div>}
    {data?.closed && <p className="wh-charge-card">Charging is closed for this booking.</p>}
    {data && !data.closed && <>
      <Handoff data={data} host={host} />
      <Summary data={data} receipt={phase === 'ready' ? sessionReceipt(data,bookingId) : null} />
      <Actions data={data} host={host} flow={flow} busy={busy} run={run} kind={kind}
        choose={choose} file={selection?.binding === binding ? selection?.file : null} />
      {import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT === 'true' && contact &&
        <BookingContact key={s?.status} bookingId={bookingId} role={role} />}
      <p className="wh-charge-note">Manual session records only. WattHood cannot turn the charger on or off.
        The electricity subtotal excludes fees. No payment is collected here.</p>
    </>}
  </main>;
}

function Handoff({ data, host }) {
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    if (!data.slot || data.booking.status !== 'confirmed') return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick,1000);
    return () => clearInterval(timer);
  },[data.slot,data.booking.status]);
  const hint = nextStep(data,host,now);
  if (!hint) return null;
  return <section className="wh-handoff" aria-label="Session guidance">
    <div>Booking #{data.booking.id.slice(-8).toUpperCase()}</div>
    {data.slot && <p className="wh-handoff-slot">{data.slot.label}</p>}
    <p role="status">{hint}</p>
  </section>;
}

function Receipt({ receipt }) {
  const [error,setError] = useState(false);
  function download() {
    setError(false);
    let url, link;
    try {
      link = document.createElement('a');
      if (!('download' in link)) throw Error();
      url = URL.createObjectURL(new Blob([receipt.text],{type:'text/plain;charset=utf-8'}));
      link.href = url;
      link.download = receipt.filename;
      document.body.appendChild(link);
      link.click();
    } catch { setError(true); }
    finally {
      link?.remove();
      if (url) setTimeout(() => URL.revokeObjectURL(url),30000);
    }
  }
  return <div className="wh-receipt">
    <h3><ReceiptText size={20} aria-hidden />Session receipt</h3>
    <dl className="wh-charge-bill">
      {receipt.rows.slice(0,3).map(([label,value]) =>
        <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
    </dl>
    <p>{receipt.note}</p>
    <button onClick={download}><Download size={17} aria-hidden />Download receipt (.txt)</button>
    {error && <p role="alert">Could not start the download. You can still review the readings above.</p>}
  </div>;
}

function Summary({ data, receipt }) {
  const { session:s, summary:m } = data;
  const [step,title] = stages[s?.status] || [0,'Waiting for check-in'];
  return <>
    {step >= 0 && <ol className="wh-charge-steps" aria-label="Charging steps">{steps.map((label,i) =>
      <li key={label} aria-current={i === step ? 'step' : undefined} className={i <= step ? 'is-filled' : ''}>
        {label}
      </li>)}</ol>}
    <section className="wh-charge-card wh-charge-hero">
      <h2><BatteryCharging size={26} aria-hidden />{title}</h2>
      {m ? <>
        <div className="wh-charge-values">
          <div><p>{m.final ? 'Verified energy' : 'Last verified usage'}</p><strong>{energy(m.wh)}</strong></div>
          <div><p>{s.status === 'completed' ? 'Electricity subtotal' : m.final ? 'Subtotal to review' : 'Subtotal so far'}</p>
            <strong className="wh-charge-amount">{rupees(m.cost)}</strong></div>
        </div>
        <dl className="wh-charge-bill">
          <dt>Initial meter</dt><dd>{energy(m.initial)}</dd>
          <dt>{m.final ? 'Final meter' : 'Last verified meter'}</dt><dd>{energy(m.latest)}</dd>
          <dt>Rate per kWh</dt><dd>{rupees(s.pricePerKWhPaise)}</dd>
          <dt><Clock3 size={14} aria-hidden />{s.status === 'in_progress' ? 'At last refresh' : 'Duration'}</dt>
          <dd>{elapsed(m.seconds)}</dd>
        </dl>
        {!m.final && <p className="wh-charge-caption">Only verified readings count. Refresh to check for updates.</p>}
      </> : s && <p>{s.powerKW} kW · {rupees(s.pricePerKWhPaise)}/kWh</p>}
      {receipt && <Receipt receipt={receipt} />}
    </section>
  </>;
}

const prompts = {
  start:['Start session','Check the EV and charger are ready. Record the manual start now?','Record start'],
  stop:['Stop session','Has charging already stopped at the charger? The app only records the stop.','Record stop'],
  complete:['Complete session','Check the final reading and subtotal above. Confirm charging has stopped and the vehicle is disconnected.','Confirm completion'],
  accept:['Confirm reading','Does the photo match the EV meter and the reading above?','Yes, confirm reading'],
  dispute:['Dispute reading','Flag this reading for review? It will be excluded from the subtotal.','Confirm dispute'],
};
function Actions({ data, host, flow, busy, run, kind, file, choose }) {
  const { actions, session:s, pendingReading:r, secret, photo, authorization } = data;
  const can = a => actions.includes(a);
  const [review, setReview] = useState(null);
  const [token, setToken] = useState('');
  const [reading, setReading] = useState('');
  const back = useRef(null);
  const [now,setNow] = useState(Date.now);
  const until = secret?.expiresAt || (can('verify_authorization') && authorization?.expiresAt);
  useEffect(() => {
    if (!until) return;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time >= until) { clearInterval(timer); flow.current?.conceal(); setToken(''); }
    };
    const timer = setInterval(tick,1000);
    tick();
    return () => clearInterval(timer);
  },[until,flow]);
  useEffect(() => { if (review) back.current?.focus(); },[review]);
  const ready = review?.view === data && review?.file === file;
  const prompt = ready && prompts[review.op];
  const ask = op => setReview({ op, view:data, file });
  const dismiss = () => setReview(null);
  const verify = r && can('verify_' + r.kind);
  let parsed = null;
  if (kind && reading) {
    try { parsed = checkReading(data,reading); } catch { /* inline guidance below */ }
  }
  const valid = parsed !== null && validMeterFile(file);
  function send() {
    if (!ready || busy) return;
    const op = review.op;
    dismiss();
    if (op === 'accept' || op === 'dispute') run('verify',{accepted:op === 'accept'});
    else if (op === 'submitReading') run(op,{kind,reading,file});
    else run(op);
  }
  const done = s?.status === 'completed';
  return <section className="wh-charge-card wh-charge-actions" aria-busy={busy}>
    <h2>{done ? 'After charging' : host ? 'Host actions' : 'Driver actions'}</h2>
    {done && <p>The session is complete. Quick messages require separate end confirmations from both people.</p>}
    {r && <div className="wh-charge-reading">
      <h3>Pending {r.kind} reading</h3><strong>{energy(r.readingWh)}</strong>
      {host && <p>Refresh after the driver responds.</p>}
      {verify && !photo && <button disabled={busy} onClick={() => run('evidence')}>View meter photo</button>}
      {verify && photo && <>
        <MeterPhoto blob={photo.blob} flow={flow} />
        {photo.loaded && !ready && <>
          <p>Compare the photo with the meter and the reading above.</p>
          <div className="wh-charge-buttons">
            <button disabled={busy} onClick={() => ask('accept')}>Confirm reading</button>
            <button disabled={busy} className="wh-charge-danger" onClick={() => ask('dispute')}>Dispute reading</button>
          </div>
        </>}
      </>}
    </div>}
    {ready ? <div className="wh-charge-review" onKeyDown={e => { if (e.key === 'Escape') dismiss(); }}>
      <p role="status">{prompt ? prompt[1] : 'Send the ' + kind + ' reading of ' + energy(parsed) + ' and this photo to the driver?'}</p>
      <div className="wh-charge-buttons">
        <button ref={back} disabled={busy} className="wh-charge-secondary" onClick={dismiss}>Go back</button>
        <button className="wh-charge-confirm" disabled={busy} onClick={send}>{prompt ? prompt[2] : 'Send reading'}</button>
      </div>
    </div> : <>
      {can('check_in') && <button disabled={busy} onClick={() => run('checkIn')}>Check in at charger</button>}
      {can('issue_authorization') && <button disabled={busy} onClick={() => run('issue')}>Generate authorization token</button>}
      {secret && secret.expiresAt > now && <div className="wh-charge-secret">
        <p>Show only to your booked host. Expires in {Math.ceil((secret.expiresAt-now)/1000)} seconds.</p>
        <code dir="ltr">{secret.token.match(/.{8}/g).map((group,i) =>
          <span key={i}>{group}</span>)}</code>
        <button disabled={busy} onClick={() => flow.current?.conceal()}>Hide token</button>
      </div>}
      {!host && !secret && authorization?.state === 'active' &&
        <p>Hidden tokens cannot be reopened. Refresh after expiry to check if you can generate another.</p>}
      {can('verify_authorization') && (until > now ?
        <form onSubmit={e => { e.preventDefault(); if (validHostToken(token)) run('verifyAuthorization',{token}); }}>
          <label htmlFor="wh-host-token">Driver authorization token</label>
          <input id="wh-host-token" type="password" autoComplete="off" spellCheck={false} value={token}
            autoCapitalize="none" autoCorrect="off" aria-describedby="wh-token-help"
            onChange={e => setToken(tokenInput(e.target.value).slice(0,65))} disabled={busy} />
          <p id="wh-token-help">{token.length > 64 ? 'Too many characters' : token.length + ' of 64 characters'} · Spaces are ignored.</p>
          {token && !/^[a-f0-9]{1,64}$/.test(token) &&
            <p role="alert">Use exactly 64 characters with digits 0–9 and letters A–F.</p>}
          <button disabled={busy || !validHostToken(token)}>Verify authorization</button>
        </form> : <p>Token expired. Refresh to check for a new one.</p>)}
      {['start','stop','complete'].filter(can).map(op =>
        <button key={op} className={'wh-charge-' + op} disabled={busy} onClick={() => ask(op)}>{prompts[op][0]}</button>)}
      {kind && <form onSubmit={e => { e.preventDefault(); if (valid) ask('submitReading'); }}>
        <h3>{kind === 'intermediate' ? 'Optional progress update' : 'Submit ' + kind + ' reading'}</h3>
        <p>Use the EV meter only. Keep people and private details out of the photo.</p>
        <button type="button" className="wh-charge-secondary wh-charge-pick" disabled={busy} onClick={choose}>
          <Camera size={18} aria-hidden />{file ? 'Replace photo' : 'Choose meter photo'}
        </button>
        {file && !validMeterFile(file) ? <p role="alert">Choose a JPEG or PNG up to 2 MiB.</p> :
          <p>{file ? 'Photo selected' : 'JPEG or PNG up to 2 MiB'}</p>}
        <label htmlFor="wh-host-reading">Cumulative reading (kWh)</label>
        <input id="wh-host-reading" inputMode="decimal" autoComplete="off" value={reading}
          onChange={e => setReading(e.target.value)} disabled={busy} placeholder="1450.200" maxLength={17} />
        {reading && parsed === null && <p role="alert">Enter up to three decimals{data.summary ? ', at least ' + energy(data.summary.latest) : ''}.</p>}
        <button className="wh-charge-submit" disabled={busy || !valid}>Review reading</button>
      </form>}
      {!done && !secret && !actions.length && <button className="wh-charge-secondary"
        disabled={busy} onClick={() => flow.current?.refresh()}>Check for updates</button>}
    </>}
  </section>;
}

// Draw the verified PNG without creating a URL or relaxing the site image policy.
function MeterPhoto({ blob, flow }) {
  const ref = useRef(null);
  useEffect(() => {
    let disposed = false;
    const canvas = ref.current;
    const model = flow.current;
    async function draw() {
      let image;
      try {
        image = await createImageBitmap(blob);
        if (disposed) return;
        if (!image.width || !image.height || image.width > 4096 || image.height > 4096 ||
            image.width * image.height > 4000000) throw Error();
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext('2d').drawImage(image,0,0);
        model?.photoReady(blob,true);
      } catch {
        if (!disposed) model?.photoReady(blob,false);
      } finally { image?.close(); }
    }
    draw();
    return () => { disposed = true; canvas.width = canvas.height = 0; };
  },[blob,flow]);
  return <canvas ref={ref} role="img" aria-label="EV meter submitted by the host" />;
}
