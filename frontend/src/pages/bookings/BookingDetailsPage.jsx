import {useEffect,useRef,useState} from 'react';
import {Link,useParams} from 'react-router';
import useAuth from '../../hooks/useAuth.js';
import {bookingRequest} from '../../utils/authStore.js';
import {BOOKING_STATUSES,bookingDate} from '../../utils/bookingHistory.js';
import {parseDetails,canCancel,canReveal,parseLocation,detailError} from '../../utils/bookingDetails.js';
import {rupees} from '../../utils/driverBooking.js';
import {CONNECTORS} from '../../utils/charger.js';
import './MyBookingsPage.css';
import './BookingDetailsPage.css';
export default function BookingDetailsPage(){
  const {bookingId}=useParams(),{user}=useAuth();
  return <Details key={`${user?.id}:${bookingId}`} id={bookingId}/>;
}
function Details({id}){
  const [row,setRow]=useState(null),[location,setLocation]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[confirm,setConfirm]=useState(false),[now,setNow]=useState(Date.now());
  const active=useRef(null);
  async function run(operation,args){
    if(active.current)return;
    const c=new AbortController();active.current=c;setBusy(true);setError('');setLocation(null);setConfirm(false);
    if(operation!=='location')setRow(null);
    try{
      if(operation==='cancel')await bookingRequest('cancel',args,c.signal);
      if(c.signal.aborted)return;
      const data=await bookingRequest(operation==='location'?'location':'bookingDetails',id,c.signal);
      if(c.signal.aborted)return;
      if(operation==='location'){if(!document.hidden&&canReveal(row,Date.now()))setLocation(parseLocation(data));}
      else setRow(parseDetails(data,id));
    }catch(e){if(!c.signal.aborted)setError(detailError(e,operation));}
    finally{if(active.current===c){active.current=null;if(!c.signal.aborted)setBusy(false);}}
  }
  useEffect(()=>{run('bookingDetails');const timer=setInterval(()=>setNow(Date.now()),1000);return()=>{clearInterval(timer);active.current?.abort();active.current=null;};},[]);
  useEffect(()=>{if(location&&!canReveal(row,now))setLocation(null);},[now,row,location]);
  // A restored history entry can contain a previous render. Invalidate the
  // reveal on departure and fetch status only on return. Never replay a cancel.
  useEffect(()=>{
    let away = false;
    function hide() {
      away = true;
      active.current?.abort();
      active.current = null;
      setLocation(null);
      setRow(null);
      setConfirm(false);
      setBusy(false);
      setError('');
    }
    function resume() {
      if (!away || document.hidden) return;
      away = false;
      setNow(Date.now());
      run('bookingDetails');
    }
    function visibility() {
      if (document.hidden) hide();
      else resume();
    }
    function restored(event) {
      if (event.persisted && !away) hide();
      resume();
    }
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [id]);
  // A short reveal limits stale information if the other party cancels.
  useEffect(()=>{
    if(!location)return;
    const timeout=setTimeout(()=>setLocation(null),30000);
    return ()=>clearTimeout(timeout);
  },[location]);
  return <main className="wh-history wh-details"><Link to="/bookings">← My bookings</Link><header><h1>Booking details</h1><button disabled={busy} onClick={()=>run('bookingDetails')}>Refresh</button></header>
    {error&&<p role="alert" className="wh-details-error">{error}</p>}{busy&&<p role="status">Loading booking information…</p>}
    {row&&<><section className="wh-history-card"><div className="wh-history-card-header"><h2>Charging reservation</h2><span className={`wh-history-status wh-history-${row.status}`}>{BOOKING_STATUSES[row.status]}</span></div><dl><dt>Reference</dt><dd>{row.id}</dd><dt>Starts (IST)</dt><dd>{bookingDate(row.startsAt)}</dd><dt>Ends (IST)</dt><dd>{bookingDate(row.endsAt)}</dd>{row.status==='requested'&&<><dt>Host response deadline</dt><dd>{bookingDate(row.responseDeadline)}</dd></>}<dt>Connector</dt><dd>{CONNECTORS[row.connector]||row.connector||'Unavailable'}</dd><dt>Power</dt><dd>{row.powerKW===null?'Unavailable':`${row.powerKW} kW`}</dd><dt>Electricity rate</dt><dd>{rupees(row.pricePerKWhPaise)}/kWh</dd></dl><p>Final electricity charges depend on metered usage.</p></section>
    {['confirmed','in_progress','completed'].includes(row.status)&&<section className="wh-history-card"><h2>Charging session</h2><p>Check in or recover your charging workflow when the controlled charging API is available.</p><Link to={`/bookings/${id}/charging`}>{import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT==='true'?'Charging & private contact':'Open charging session'}</Link></section>}
    <section className="wh-history-card"><h2>Charger location</h2><p>Only the booked driver can reveal this charger after the host accepts, from 24 hours before the start until the scheduled end. The server checks access. No live GPS is shared.</p>{canReveal(row,now)&&<button disabled={busy} onClick={()=>location?setLocation(null):run('location')}>{location?'Hide location':'Reveal location'}</button>}{location&&canReveal(row,now)&&<div className="wh-details-address"><p>{location.address}</p><p>Latitude: {location.latitude} · Longitude: {location.longitude}</p><p>This address hides after 30 seconds. Reveal again to recheck access. Previously disclosed information cannot be recalled.</p></div>}</section>
    {canCancel(row,now)&&<section className="wh-history-card"><h2>Cancel reservation</h2><p>Cancellation releases reserved slots. The server validates the current booking revision.</p>{confirm?<div role="group" aria-label="Confirm cancellation"><p>Are you sure you want to cancel this booking?</p><button disabled={busy} className="wh-details-danger" onClick={()=>run('cancel',{id,revision:row.revision})}>Confirm cancellation</button><button disabled={busy} onClick={()=>setConfirm(false)}>Keep booking</button></div>:<button className="wh-details-danger" disabled={busy} onClick={()=>{setLocation(null);setConfirm(true);}}>Cancel booking</button>}</section>}</>}
  </main>;
}
