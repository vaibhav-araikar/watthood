import {useEffect,useRef,useState} from 'react';
import {Link,useSearchParams} from 'react-router';
import useAuth from '../../hooks/useAuth.js';
import {bookingRequest} from '../../utils/authStore.js';
import {BOOKING_STATUSES,bookingDate,historyError,mergeHistory} from '../../utils/bookingHistory.js';
import {hostHistoryParams,parseHostPage,hostActions,remainingSeconds,hostActionArgs,validateActionResult,hostActionError,validBookingId} from '../../utils/hostBookings.js';
import {CONNECTORS} from '../../utils/charger.js';
import {rupees} from '../../utils/driverBooking.js';
import './MyBookingsPage.css';
import './HostBookingsPage.css';

export default function HostBookingsPage(){
 const {user,isVerified,sessionGeneration}=useAuth();
 const [params]=useSearchParams();
 const focus=validBookingId(params.get('booking'))?params.get('booking'):null;
 if(!isVerified||user?.role!=='verified_host')return <main className="wh-history"><h1>Host access required</h1><p>Only approved and verified hosts can manage reservations.</p><Link to="/account/host">View host application</Link></main>;
 return <Dashboard key={`${user.id}:${sessionGeneration}:${focus||''}`} focus={focus}/>;
}
function Dashboard({focus}){
 const [status,setStatus]=useState(focus?'':'requested'),[generation,setGeneration]=useState(0);
 return <main className="wh-history wh-host-bookings"><Link to="/account/chargers">← My chargers</Link><header><div><h1>Manage bookings</h1><p>Charging reservations for your chargers. All times are in IST.</p></div><button onClick={()=>setGeneration(v=>v+1)}>Refresh</button></header>
 <label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All bookings</option>{Object.entries(BOOKING_STATUSES).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 <Results key={`${status}:${generation}`} status={status} focus={focus}/></main>;
}
function Results({status,focus}){
 const [rows,setRows]=useState([]),[cursor,setCursor]=useState(null),[busy,setBusy]=useState(true),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState(null),[now,setNow]=useState(Date.now()),[blocked,setBlocked]=useState(false);
 const active=useRef(null);
 async function run(next=null,action=null){
  if(active.current)return;
  const controller=new AbortController();active.current=controller;setBusy(true);setError('');setNotice('');setConfirm(null);
  if(action)setBlocked(true);
  try{
   if(action){
    const result=await bookingRequest('hostAction',action,controller.signal);
    if(controller.signal.aborted)return;
    validateActionResult(result,action);setNotice('Booking updated successfully.');
   }
   const page=parseHostPage(await bookingRequest('history',hostHistoryParams(status,action?null:next),controller.signal));
   if(controller.signal.aborted)return;
   if(next&&page.nextCursor===next)throw Error('Repeated cursor');
   setRows(old=>next&&!action?mergeHistory(old,page.bookings):page.bookings);setCursor(page.nextCursor);setLoaded(true);setBlocked(false);
  }catch(e){if(!controller.signal.aborted){setError(action?hostActionError(e):historyError(e));setBlocked(true);}}
  finally{if(active.current===controller){active.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 useEffect(()=>{run();const timer=setInterval(()=>setNow(Date.now()),1000);return()=>{clearInterval(timer);active.current?.abort();active.current=null;};},[]);
 function submit(row,action){if(busy||blocked||active.current)return;try{run(null,hostActionArgs(row,action));}catch{setConfirm(null);setError('Action deadline passed. Refresh booking history.');setBlocked(true);}}
 return <section aria-busy={busy} aria-label="Host booking history">
 {focus&&!rows.some(row=>row.id===focus)&&<p className="wh-host-focus">Notification reference: {focus}. Select All bookings and load more to locate this reservation.</p>}
 {notice&&<p role="status">{notice}</p>}{error&&<div className="wh-history-error" role="alert"><p>{error}</p><button disabled={busy} onClick={()=>run()}>Reload history</button></div>}
 {loaded&&!rows.length&&!error&&<div className="wh-history-card"><h2>No matching reservations</h2><p>New charging requests will appear here.</p></div>}
 <div className="wh-history-grid">{rows.map(row=>{const seconds=remainingSeconds(row,now),actions=hostActions(row,now);return <article key={row.id} className={`wh-history-card ${focus===row.id?'wh-host-highlight':''}`}><div className="wh-history-card-header"><h2>Charging reservation</h2><span className={`wh-history-status wh-history-${row.status}`}>{BOOKING_STATUSES[row.status]}</span></div><dl><dt>Reference</dt><dd>{row.id}</dd><dt>Starts</dt><dd>{bookingDate(row.startsAt)}</dd><dt>Ends</dt><dd>{bookingDate(row.endsAt)}</dd><dt>Connector</dt><dd>{CONNECTORS[row.connector]||row.connector||'Unavailable'}</dd><dt>Power</dt><dd>{row.powerKW===null?'Unavailable':`${row.powerKW} kW`}</dd><dt>Electricity rate</dt><dd>{rupees(row.pricePerKWhPaise)}/kWh</dd></dl>
 {['confirmed','in_progress','completed'].includes(row.status)&&<p><Link to={`/host/bookings/${row.id}/charging`}>{import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT==='true'?'Charging & private contact':'Manage charging session'}</Link></p>}
 {row.status==='requested'&&<p className="wh-host-countdown">{seconds?`Respond within ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`:'Response window ended. Refresh for current status.'}</p>}
 {actions.length>0&&<div className="wh-host-actions">{confirm?.id===row.id&&actions.includes(confirm.action)?<><p>Confirm {confirm.action} for this reservation?</p><button disabled={busy||blocked} onClick={()=>submit(row,confirm.action)}>Confirm {confirm.action}</button><button disabled={busy} onClick={()=>setConfirm(null)}>Go back</button></>:actions.map(action=><button key={action} disabled={busy||blocked} className={action==='accept'?'':'wh-host-secondary'} onClick={()=>setConfirm({id:row.id,action})}>{action==='accept'?'Accept booking':action==='reject'?'Reject':'Cancel booking'}</button>)}</div>}
 </article>;})}</div>
 {busy&&<p role="status">Loading reservations…</p>}{loaded&&cursor&&!error&&<button disabled={busy} onClick={()=>run(cursor)}>Load more</button>}
 </section>;
}
