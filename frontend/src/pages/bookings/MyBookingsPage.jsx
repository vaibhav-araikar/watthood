import {useEffect,useState,useRef} from 'react';
import {Link} from 'react-router';
import useAuth from '../../hooks/useAuth.js';
import {bookingRequest} from '../../utils/authStore.js';
import {BOOKING_STATUSES,historyParams,parseHistoryPage,mergeHistory,historyError,bookingDate} from '../../utils/bookingHistory.js';
import {rupees} from '../../utils/driverBooking.js';
import {CONNECTORS} from '../../utils/charger.js';
import './MyBookingsPage.css';

export default function MyBookingsPage(){
  const {user}=useAuth();
  return <History key={user?.id}/>;
}
function History(){
  const [status,setStatus]=useState(''),[reload,setReload]=useState(0);
  return <main className="wh-history"><Link to="/discover">← Find chargers</Link><header><div><h1>My bookings</h1><p>Manage your charging reservations. All times are in IST.</p></div><button onClick={()=>setReload(v=>v+1)}>Refresh</button></header>
    <label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All bookings</option>{Object.entries(BOOKING_STATUSES).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <HistoryResults key={`${status}:${reload}`} status={status}/>
  </main>;
}
function HistoryResults({status}){
  const [rows,setRows]=useState([]),[cursor,setCursor]=useState(null),[loading,setLoading]=useState(true),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
  const active=useRef(null);
  async function fetchPage(next=null){
    if(active.current)return;
    const controller=new AbortController();active.current=controller;setLoading(true);setError('');
    try{
      const page=parseHistoryPage(await bookingRequest('history',historyParams(status,next),controller.signal));
      if(controller.signal.aborted)return;
      if(next&&page.nextCursor===next)throw Error('Repeated pagination cursor');
      setRows(old=>next?mergeHistory(old,page.bookings):page.bookings);setCursor(page.nextCursor);setLoaded(true);
    }catch(e){if(!controller.signal.aborted)setError(historyError(e));}
    finally{if(active.current===controller){active.current=null;if(!controller.signal.aborted)setLoading(false);}}
  }
  useEffect(()=>{fetchPage();return()=>{active.current?.abort();active.current=null;};},[]);
  return <section aria-label="Booking history" aria-busy={loading}>
    {error&&<div className="wh-history-error" role="alert"><p>{error}</p><button disabled={loading} onClick={()=>fetchPage(loaded?cursor:null)}>Retry</button></div>}
    {loaded&&!rows.length&&!error&&<div className="wh-history-card"><h2>No bookings found</h2><p>{status?'No bookings match this status.':'Find a charger to request your first booking.'}</p><Link to="/discover">Explore chargers</Link></div>}
    <div className="wh-history-grid">{rows.map(row=><article className="wh-history-card" key={row.id}><div className="wh-history-card-header"><h2>Charging reservation</h2><span className={`wh-history-status wh-history-${row.status}`}>{BOOKING_STATUSES[row.status]}</span></div><dl><dt>Starts</dt><dd>{bookingDate(row.startsAt)}</dd><dt>Ends</dt><dd>{bookingDate(row.endsAt)}</dd><dt>Connector</dt><dd>{CONNECTORS[row.connector]||row.connector||'Unavailable'}</dd><dt>Power</dt><dd>{row.powerKW===null?'Unavailable':`${row.powerKW} kW`}</dd><dt>Electricity rate</dt><dd>{rupees(row.pricePerKWhPaise)}/kWh</dd><dt>Reference</dt><dd className="wh-history-reference">{row.id}</dd></dl><Link to={`/bookings/${row.id}`}>View booking details</Link></article>)}</div>
    {loading&&<p role="status">Loading bookings…</p>}
    {loaded&&cursor&&!error&&<button disabled={loading} onClick={()=>fetchPage(cursor)}>Load more</button>}
    {loaded&&!cursor&&rows.length>0&&<p className="wh-history-end">All matching bookings loaded.</p>}
  </section>;
}
