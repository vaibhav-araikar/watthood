import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Zap, Wallet, Banknote, RotateCcw, RefreshCw, ChevronRight, CircleCheck, EvCharger,
  Printer, X, ArrowLeft, ArrowUpRight, ReceiptText, FlaskConical, ChevronDown, Clock3
} from 'lucide-react';
import { money, energy, parseView, titles, states, totals } from './paymentView.js';
import './PaymentPreview.css';

// Keep each short-lived capability in its own tab. No permanent browser storage.
const hash = location.hash.slice(1);
if (hash) {
  history.replaceState(null, '', location.pathname);
  sessionStorage.setItem('whPreview', hash);
}
const token = sessionStorage.getItem('whPreview') ?? '';
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const formatDate = text => date.format(new Date(text));
async function request(path, method = 'GET') {
  const response = await fetch('/preview/' + path, {
    method, cache: 'no-store', credentials: 'omit',
    headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) throw new Error('Could not refresh the preview');
  return parseView(await response.json());
}

function Waves() {
  const ref = useRef(null);
  useEffect(() => {
    const ctx = ref.current.getContext('2d');
    ctx.clearRect(0, 0, 600, 360);
    ctx.strokeStyle = 'rgba(5,99,54,0.35)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 29; i++) {
      ctx.beginPath();
      ctx.moveTo(600, 18 + 10 * i);
      ctx.bezierCurveTo(300, -48 + 12 * i, 460 - 11 * i, 438 - 5 * i, -30 + i * 7, 360 + 5 * i);
      ctx.stroke();
    }
  }, []);
  return <canvas ref={ref} aria-hidden="true" width="600" height="360"/>;
}
function Summary({ data }) {
  const icons = [Wallet, Banknote, data.role === 'host' ? Clock3 : RotateCcw];
  return <section className="summary" aria-label="All sessions">
    {totals(data).map(([label, amount], index) => {
      const Icon = icons[index];
      return <article key={label}>
        {index === 0 && <Waves/>}
        <span><Icon size={19}/>{label}</span>
        <strong>{money(amount)}</strong>
      </article>;
    })}
  </section>;
}
function Status({ state }) {
  return <span className={'status ' + state}>{states[state]}</span>;
}
function Bill({ row, role, onPay, busy, back }) {
  const host = role === 'host';
  return <aside className="panel bill">
    <button className="back" onClick={back}><ArrowLeft size={17}/> All sessions</button>
    <div className="billtitle"><h2>{host ? 'Earnings details' : 'Invoice details'}</h2>
      <button aria-label="Print details" title="Print or save as PDF" className="print" onClick={() => window.print()}><Printer size={18}/></button>
    </div>
    <div className="billhead"><div><h3>{row.station}</h3><small>{row.id} · {formatDate(row.date)}</small></div><Status state={row.state}/></div>
    <dl>
      <div><dt>Energy delivered</dt><dd>{energy(row.wh)}</dd></div>
      <div><dt>Rate per kWh</dt><dd>{money(row.rate)}</dd></div>
      <div><dt>Electricity</dt><dd>{money(row.electricity)}</dd></div>
      {!host && <div><dt>Convenience fee</dt><dd>{money(row.fee)}</dd></div>}
      {!host && row.tax > 0 && <div><dt>Test tax</dt><dd>{money(row.tax)}</dd></div>}
      {row.refund > 0 && <div><dt>Refund</dt><dd>−{money(row.refund)}</dd></div>}
      <div className="total"><dt>{host ? (row.state === 'pending' ? 'Expected earnings' : 'Net earnings') : row.state === 'due' ? 'Total due' : 'Net paid'}</dt><dd>{money(row.net)}</dd></div>
      {role === 'finance' && <div><dt>Host payout sent</dt><dd>{money(row.payout)}</dd></div>}
    </dl>
    {role === 'driver' && row.state === 'due' &&
      <button className="primary" disabled={busy} onClick={onPay}>Simulate payment <ArrowUpRight size={18}/></button>}
    {row.state === 'hold' && <p className="note">Host payout is paused while this session is under review.</p>}
    <p className="printnote">WattHood · Simulation only · No money transferred</p>
  </aside>;
}
function Confirm({ row, close, confirm }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="confirm-title" onCancel={close}>
    <button className="dismiss" onClick={close} aria-label="Close"><X size={20}/></button>
    <FlaskConical size={28} color="#38e88a"/>
    <h2 id="confirm-title">Simulate payment?</h2>
    <p>{row.station} · {row.id}</p>
    <strong>{money(row.net)}</strong>
    <p>This marks the test invoice as paid. No money will move.</p>
    <div><button onClick={close}>Cancel</button><button className="primary" onClick={confirm}>Confirm simulation</button></div>
  </dialog>;
}
function Payments() {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('all');
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [asking, setAsking] = useState(false);
  const lock = useRef(false);
  async function load(payId) {
    if (lock.current) return;
    lock.current = true;
    setAsking(false);
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await request(payId ? 'pay/' + payId : 'history', payId ? 'POST' : 'GET');
      if (payId) {
        if (result.rows.find(r => r.id === payId)?.state !== 'paid') throw new Error();
        setFilter('all');
        setSuccess('Simulated payment recorded for ' + payId + '.');
      }
      setData(result);
    } catch {
      setError(payId ? 'Payment status is uncertain. Refresh before trying again.' :
        'Could not load payments. Check the preview server or reopen your current role link.');
    } finally { setBusy(false); lock.current = false; }
  }
  useEffect(() => { load(); }, []);
  const role = data?.role;
  const options = [...new Set(data?.rows.map(r => r.state))];
  const activeFilter = options.includes(filter) ? filter : 'all';
  const rows = data?.rows.filter(r => activeFilter === 'all' || r.state === activeFilter) ?? [];
  const chosen = rows.find(r => r.id === selected) ?? rows[0];
  return <>
    <header><div className="wrap top">
      <strong className="brand"><i><Zap size={20} fill="currentColor"/></i>WattHood</strong>
      <div className="sandbox"><FlaskConical size={16}/> Simulation</div>
      {data && <div className="role">{role === 'finance' ? 'Finance · Read only' : role}</div>}
    </div></header>
    <main className="wrap">
      <div className="heading">
        <h1>{titles[role] ?? 'Payments'}</h1>
        <button disabled={busy} onClick={() => load()} className="refresh"><RefreshCw size={16}/>{busy ? 'Updating…' : 'Refresh'}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {success && <p role="status"><CircleCheck size={18}/>{success}</p>}
      {data && <>
        <Summary data={data}/>
        <section className={'workspace' + (details && chosen ? ' open' : '')}>
          <div className="panel history">
            <div className="panelhead">
              <h2>{role === 'host' ? 'Charging sessions' : 'Payment history'}</h2>
              <label><select aria-label="Filter by status" value={activeFilter}
                onChange={e => { setFilter(e.target.value); setSelected(''); }}>
                <option value="all">All statuses</option>
                {options.map(key => <option key={key} value={key}>{states[key]}</option>)}
              </select><ChevronDown size={14}/></label>
            </div>
            {rows.map(row => <button key={row.id} type="button" className="session" aria-pressed={row.id === chosen.id}
              onClick={() => { setSelected(row.id); setDetails(true); }}>
              <i><EvCharger size={21}/></i><span className="station">{row.station}<small>{formatDate(row.date)} · {energy(row.wh)}</small></span>
              <Status state={row.state}/><strong>{money(row.net)}</strong><ChevronRight size={16}/>
            </button>)}
            {!rows.length && <p className="empty"><ReceiptText/> No sessions yet</p>}
          </div>
          {chosen && <Bill row={chosen} role={role} busy={busy || !!error}
            back={() => setDetails(false)} onPay={() => setAsking(true)}/>}
        </section>
        {asking && chosen && <Confirm row={chosen} close={() => setAsking(false)} confirm={() => load(chosen.id)}/>}
      </>}
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<Payments/>);
