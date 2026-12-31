import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, MapPin, RefreshCw } from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import { bookingRequest } from '../../utils/authStore.js';
import { bookingDate } from '../../utils/bookingHistory.js';
import { canCancel, canReveal } from '../../utils/bookingDetails.js';
import { driverReservation, filterSuffix, watchPage } from '../../utils/bookingJourney.js';
import BookingCard from './BookingCard.jsx';
import './MyBookingsPage.css';
import './BookingDetailsPage.css';

export default function BookingDetailsPage() {
  const { bookingId } = useParams();
  const { user, isVerified, sessionGeneration } = useAuth();
  const [params] = useSearchParams();
  if (!user?.id || !isVerified || !/^[a-f0-9]{24}$/.test(bookingId || '')) {
    return <main className="wh-history"><p>Booking unavailable.</p><Link to="/bookings">My bookings</Link></main>;
  }
  const suffix = filterSuffix(params.get('status'));
  return <Details key={[user.id,sessionGeneration,bookingId].join(':')} id={bookingId} suffix={suffix} />;
}

function Details({ id, suffix }) {
  const model = useRef(null);
  const [view,render] = useState({busy:'read'});
  const { row, busy, review, location, error, notice } = view;
  const [now,setNow] = useState(Date.now);
  const cancelButton = useRef(null);
  useEffect(() => {
    const desk = driverReservation({ id, request:bookingRequest, render });
    model.current = desk;
    return watchPage(desk);
  },[id]);
  useEffect(() => {
    if (!row || !['requested','confirmed','in_progress'].includes(row.status)) return;
    const tick = () => setNow(Date.now());
    tick();
    const interval = setInterval(tick,1000);
    return () => clearInterval(interval);
  },[row]);
  useEffect(() => {
    if ((location && !canReveal(row,now)) || (review && !canCancel(row,now))) model.current.dismiss(row);
  },[row,location,review,now]);
  useEffect(() => {
    if (!location) return;
    const timer = setTimeout(() => model.current?.dismiss(row),30000);
    return () => clearTimeout(timer);
  },[location,row]);
  function keep() {
    model.current.dismiss(row);
    requestAnimationFrame(() => cancelButton.current?.focus());
  }
  const canLocate = canReveal(row,now) && !review;
  const canStop = canCancel(row,now);
  return <main className="wh-history wh-trips wh-details">
    <nav aria-label="Driver shortcuts">
      <Link to={'/bookings'+suffix}><ArrowLeft size={17} aria-hidden />My bookings</Link>
      <button className="wh-trip-refresh" disabled={!!busy} onClick={() => model.current.load()}>
        <RefreshCw size={16} aria-hidden />Refresh
      </button>
    </nav>
    <header><div><h1>Booking details</h1><p>All times in IST</p></div></header>
    {error && <div className="wh-history-error" role="alert"><p>{error}</p>
      <button onClick={() => model.current.load()}>Check booking status</button></div>}
    {notice && <p role="status" className="wh-trip-success">{notice}</p>}
    {busy && <p role="status">{busy === 'cancel' ? 'Cancelling booking…' :
      busy === 'location' ? 'Checking location access…' : 'Checking booking…'}</p>}
    {row && <>
      <BookingCard row={row} suffix={suffix} detail disabled={!!busy || review} />
      {!review && ['confirmed','in_progress','requested'].includes(row.status) && <section className="wh-history-card">
        <h2><MapPin size={18} aria-hidden />Charger location</h2>
        <p>Only the booked driver can reveal the address after host acceptance, from 24 hours before the start until the scheduled end.</p>
        {canLocate && <button disabled={!!busy} onClick={() => location ? model.current.dismiss(row) : model.current.reveal(row)}>
          {location ? 'Hide location' : 'Reveal location'}</button>}
        {canLocate && location && <div className="wh-details-address">
          <p>{location.address}</p><p>Latitude {location.latitude} · Longitude {location.longitude}</p>
          <p>Hides after 30 seconds. Reveal again to check access.</p>
        </div>}
      </section>}
      {canStop && <section className="wh-history-card">
        {review ? <div role="group" aria-labelledby="wh-cancel-title" className="wh-trip-review"
          onKeyDown={e => { if (e.key === 'Escape') keep(); }}>
          <h2 id="wh-cancel-title">Cancel this booking?</h2>
          <p>{bookingDate(row.startsAt)} IST · #{row.id.slice(-8).toUpperCase()}</p>
          <p>This releases your slot. You will need to book again if you change your mind.</p>
          <button autoFocus onClick={keep}>Keep booking</button>
          <button className="wh-details-danger" onClick={() => model.current.cancel(row)}>Confirm cancellation</button>
        </div> : <>
          <h2>Plans changed?</h2>
          <button ref={cancelButton} className="wh-details-danger" disabled={!!busy}
            onClick={() => model.current.review(row)}>Cancel booking</button>
        </>}
      </section>}
      {['cancelled','expired','rejected','no_show'].includes(row.status) && <Link to="/discover">Find another charger</Link>}
    </>}
  </main>;
}
