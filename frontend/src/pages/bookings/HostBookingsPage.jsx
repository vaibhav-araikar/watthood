import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, PlugZap, RefreshCw, Zap } from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import { bookingRequest } from '../../utils/authStore.js';
import { BOOKING_STATUSES, bookingDate } from '../../utils/bookingHistory.js';
import { hostActions, remainingSeconds, validBookingId } from '../../utils/hostBookings.js';
import { chargerLabel, createHostDesk, decisionText } from '../../utils/hostDesk.js';
import { CONNECTORS, formatChargerPrice } from '../../utils/charger.js';
import './MyBookingsPage.css';
import './HostBookingsPage.css';

export default function HostBookingsPage() {
  const { user, isVerified, sessionGeneration } = useAuth();
  const [params] = useSearchParams();
  const focus = validBookingId(params.get('booking')) ? params.get('booking').toLowerCase() : null;
  if (!isVerified || user?.role !== 'verified_host') {
    return <main className="wh-history">
      <h1>Host access required</h1><p>Only approved and verified hosts can manage reservations.</p>
      <Link to="/account/host">View host application</Link>
    </main>;
  }
  return <Dashboard key={[user.id, sessionGeneration, focus].join(':')} focus={focus} />;
}

function Dashboard({ focus }) {
  const initial = focus ? '' : 'requested';
  const desk = useRef(null);
  const [view, setView] = useState({ status: initial, rows: [], phase: 'loading' });
  useEffect(() => {
    const model = createHostDesk(bookingRequest, setView, initial);
    desk.current = model;
    const sleep = () => model.suspend();
    const sync = () => document.hidden ? sleep() : model.resume();
    const restore = event => { if (event.persisted) sync(); };
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', sleep);
    window.addEventListener('pageshow', restore);
    sync();
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', sleep);
      window.removeEventListener('pageshow', restore);
      model.close();
      desk.current = null;
    };
  }, [initial]);

  const { status, phase, rows, notice, error, cursor, review } = view;
  const saving = phase === 'saving';
  const loading = phase === 'loading' || phase === 'more';
  const locked = saving || phase === 'hidden';
  const refresh = () => desk.current?.load();
  return <main className="wh-history wh-host-bookings">
    <div className="wh-host-top">
      {saving ? <span>Saving decision…</span> :
        <Link to="/account/chargers"><ArrowLeft size={17} aria-hidden />My chargers</Link>}
      <button className="wh-host-refresh" disabled={locked || loading} onClick={refresh}>
        <RefreshCw size={16} aria-hidden />Refresh
      </button>
    </div>
    <header>
      <div><span className="wh-host-kicker">Host dashboard</span><h1>Manage bookings</h1></div>
      <select aria-label="Filter bookings by status" disabled={locked} value={status}
        onChange={event => desk.current?.load(event.target.value)}>
        <option value="">All bookings</option>
        {Object.entries(BOOKING_STATUSES).map(([value, label]) =>
          <option value={value} key={value}>{value === 'requested' ? 'Requests' : label}</option>)}
      </select>
    </header>
    <div className="wh-host-meta">
      <span>{phase === 'ready' ? rows.length + (cursor ? '+' : '') + ' shown' : 'Reservations'}</span>
      <span>All times in IST</span>
    </div>
    {notice && <div className="wh-host-success">
      <span role="status">{notice}</span>
      {phase === 'ready' && view.acceptedId && !rows.some(row => row.id === view.acceptedId) &&
        <Link className="wh-host-session wh-host-accepted" to={'/host/bookings/' + view.acceptedId + '/charging'}>
          Open accepted booking <ArrowRight size={17} aria-hidden />
        </Link>}
    </div>}
    {error && <div className="wh-history-error" role="alert">
      <p>{error}</p><button onClick={refresh}>Reload history</button>
    </div>}
    {saving && <p role="status">Updating booking…</p>}
    {focus && phase === 'ready' && !rows.some(row => row.id === focus) &&
      <p className="wh-host-focus">Booking #{focus.slice(-8).toUpperCase()} is outside this list.
        Check All bookings{cursor ? ' and load more' : ''}.</p>}
    <section aria-label="Host booking history" aria-busy={saving || loading}>
      {phase === 'ready' && !rows.length && <div className="wh-history-card wh-host-empty">
        <CalendarDays size={30} aria-hidden />
        <h2>{status === 'requested' ? 'No requests waiting' : 'No matching reservations'}</h2>
        {status && <button onClick={() => desk.current?.load('')}>View all bookings</button>}
      </div>}
      <div className="wh-history-grid">
        {rows.map(row => <article key={row.id}
          className={'wh-history-card' + (row.id === focus ? ' wh-host-highlight' : '')}>
          <div className="wh-history-card-header">
            <h2><PlugZap size={20} aria-hidden />{chargerLabel(row.chargerId)}</h2>
            <span className={'wh-history-status wh-history-' + row.status}>{BOOKING_STATUSES[row.status]}</span>
          </div>
          <dl>
            <dt>Starts</dt><dd>{bookingDate(row.startsAt)}</dd>
            <dt>Ends</dt><dd>{bookingDate(row.endsAt)}</dd>
          </dl>
          <div className="wh-host-rate">
            <span><Zap size={16} aria-hidden />{CONNECTORS[row.connector]} · {row.powerKW} kW</span>
            <strong>{formatChargerPrice(row.pricePerKWhPaise)}</strong>
          </div>
          <details><summary>Booking #{row.id.slice(-8).toUpperCase()}</summary>
            <p>Booking ID · {row.id}</p><p>Charger ID · {row.chargerId}</p>
          </details>
          {['confirmed', 'in_progress', 'completed'].includes(row.status) && !saving &&
            <Link className="wh-host-session" to={'/host/bookings/' + row.id + '/charging'}>
              {row.status === 'completed' ? 'View session receipt' : import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT === 'true'
                ? 'Charging & private contact' : 'Manage charging session'}<ArrowRight size={17} aria-hidden />
            </Link>}
          {['requested', 'confirmed'].includes(row.status) &&
            <Decisions row={row} review={review?.id === row.id ? review : null}
              disabled={phase !== 'ready'} desk={desk} />}
        </article>)}
      </div>
      {loading && <p role="status">Loading reservations…</p>}
      {phase === 'ready' && cursor && <button onClick={() => desk.current?.more()}>Load more</button>}
    </section>
  </main>;
}

function Decisions({ row, review, disabled, desk }) {
  const [now, setNow] = useState(Date.now);
  const seconds = remainingSeconds(row, now);
  const actions = hostActions(row, now);
  const active = actions.length > 0;
  const confirming = review && actions.includes(review.action);
  const back = useRef(null);
  useEffect(() => {
    if (!active || disabled) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, disabled, row]);
  useEffect(() => { if (confirming) back.current?.focus(); }, [confirming]);
  const choose = action => desk.current?.review(row.id, action);
  const dismiss = () => desk.current?.review(null);
  return <div className="wh-host-decisions">
    {row.status === 'requested' && <p className="wh-host-countdown">
      <Clock3 size={16} aria-hidden />{seconds ?
        'Respond within ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') :
        'Response window ended. Refresh for current status.'}
    </p>}
    {active && (confirming ?
      <div className="wh-host-review" onKeyDown={e => { if (e.key === 'Escape') dismiss(); }}>
        <p role="status">{decisionText[review.action].detail}</p>
        <div className="wh-host-actions">
          <button ref={back} className="wh-host-back" disabled={disabled} onClick={dismiss}>Go back</button>
          <button className={'wh-host-confirm is-' + review.action} disabled={disabled}
            onClick={() => desk.current?.confirm(review)}>{decisionText[review.action].confirm}</button>
        </div>
      </div> :
      <div className="wh-host-actions">{actions.map(action =>
        <button key={action} className={'wh-host-' + action} disabled={disabled}
          onClick={() => choose(action)}>{decisionText[action].label}</button>)}
      </div>)}
  </div>;
}
