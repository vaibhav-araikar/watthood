import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, MapPin, RefreshCw } from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import { bookingRequest } from '../../utils/authStore.js';
import { BOOKING_STATUSES } from '../../utils/bookingHistory.js';
import { driverHistory, filterStatus, filterSuffix, watchPage } from '../../utils/bookingJourney.js';
import BookingCard from './BookingCard.jsx';
import './MyBookingsPage.css';

export default function MyBookingsPage() {
  const { user, sessionGeneration, isVerified } = useAuth();
  const [params,setParams] = useSearchParams();
  const status = filterStatus(params.get('status'));
  const change = value => setParams(value ? {status:value} : {}, {replace:true});
  if (!user?.id || !isVerified) return <main className="wh-history"><Link to="/">Return to your account</Link></main>;
  return <main className="wh-history wh-trips">
    <nav aria-label="Driver shortcuts"><Link to="/"><ArrowLeft size={16} aria-hidden />Home</Link>
      <Link to="/discover"><MapPin size={17} aria-hidden />Find chargers</Link></nav>
    <header><div><h1>My bookings</h1><p>Newest bookings first · All times in IST</p></div></header>
    <History key={[user.id,sessionGeneration,status].join(':')} status={status} change={change} />
  </main>;
}

function History({ status, change }) {
  const model = useRef(null);
  const [{ rows, loading, error, more },render] = useState({rows:[],loading:true});
  useEffect(() => {
    const list = driverHistory({status,request:bookingRequest,render});
    model.current = list;
    return watchPage(list);
  },[status]);
  return <>
    <div className="wh-trip-tools">
      <label>Booking status
        <select value={status} onChange={e => change(e.target.value)}>
          <option value="">All bookings</option>
          {Object.entries(BOOKING_STATUSES).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button className="wh-trip-refresh" disabled={loading} onClick={() => model.current.load()}>
        <RefreshCw size={16} aria-hidden />Refresh
      </button>
    </div>
    <section aria-label="Booking history" aria-busy={!!loading}>
      <div className="wh-history-grid">{rows.map(row =>
        <BookingCard key={row.id} row={row} suffix={filterSuffix(status)} />)}</div>
      {error && <div className="wh-history-error" role="alert"><p>{error}</p>
        <button onClick={() => more ? model.current.more() : model.current.load()}>Retry</button></div>}
      {loading && <p role="status">Loading bookings…</p>}
      {!rows.length && !error && !loading && <div className="wh-history-card wh-trip-empty">
        <h2>{status ? 'No matching bookings' : 'No bookings yet'}</h2>
        {status ? <button onClick={() => change('')}>Show all bookings</button> :
          <Link to="/discover">Find your first charger</Link>}
      </div>}
      {!error && more && <button onClick={() => model.current.more()}>Load more</button>}
      {!error && !loading && !more && rows.length > 0 && <p className="wh-history-end" role="status">
        {rows.length} {rows.length === 1 ? 'booking' : 'bookings'} shown
      </p>}
    </section>
  </>;
}
