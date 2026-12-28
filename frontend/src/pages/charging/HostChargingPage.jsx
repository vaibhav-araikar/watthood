import {useEffect,useRef,useState} from 'react';
import {Link,useParams} from 'react-router';
import {Zap,ShieldCheck,BatteryCharging,RefreshCw,Camera} from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import {chargingRequest} from '../../utils/authStore.js';
import {kwh,money,chargingError} from '../../utils/driverCharging.js';
import {parseHostRecovery,meterWh,validMeterFile,validHostToken,uploadKind} from '../../utils/hostCharging.js';
import './DriverChargingPage.css';
import BookingContact from './BookingContact.jsx';
import './HostChargingPage.css';
export default function HostChargingPage(){
 const {bookingId}=useParams(),{user,sessionGeneration}=useAuth();
 return <HostCharging key={`${user?.id}:${sessionGeneration}:${bookingId}`} bookingId={bookingId}/>;
}
function HostCharging({bookingId}){
 const [state,setState]=useState(null),[progress,setProgress]=useState(null),[token,setToken]=useState(''),[reading,setReading]=useState(''),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const active=useRef(null),input=useRef(null);
 function clearPrivate(){setToken('');setReading('');setFile(null);if(input.current)input.current.value='';}
 async function recover(signal){
  const next=parseHostRecovery(await chargingRequest('recovery',bookingId,signal),bookingId);
  if(signal.aborted)return;
  setState(next);setProgress(null);
  if(next.actions.includes('progress')){
   const result=await chargingRequest('progress',{sessionId:next.session.id,revision:next.session.revision},signal);
   if(!signal.aborted)setProgress(result);
  }
 }
 async function run(op='refresh'){
  if(active.current||document.hidden)return;
  const c=new AbortController();active.current=c;setBusy(true);setError('');
  try{
   const s=state?.session,a={sessionId:s?.id,revision:s?.revision},actions=state?.actions||[];
   if(op==='verifyAuthorization'){
    if(!actions.includes('verify_authorization')||!validHostToken(token))throw Error('Invalid token');
    await chargingRequest(op,{...a,token:token.trim()},c.signal);
   }else if(op==='submitReading'){
    const kind=uploadKind(state);if(!kind||!validMeterFile(file))throw Error('Invalid meter image');
    await chargingRequest(op,{...a,kind,readingWh:meterWh(reading),file},c.signal);
   }else if(['start','stop','complete'].includes(op)){
    if(!actions.includes(op))throw Error('Action not permitted');
    await chargingRequest(op,a,c.signal);
   }
   if(!c.signal.aborted){clearPrivate();await recover(c.signal);}
  }catch(e){if(!c.signal.aborted){clearPrivate();setState(null);setProgress(null);setError(chargingError(e));}}
  finally{if(active.current===c){active.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 useEffect(()=>{
  run();function visibility(){if(document.hidden){active.current?.abort();active.current=null;clearPrivate();setState(null);setProgress(null);setBusy(false);}else run();}
  document.addEventListener('visibilitychange',visibility);
  return()=>{document.removeEventListener('visibilitychange',visibility);active.current?.abort();active.current=null;};
 },[]);
 const s=state?.session,r=state?.pendingReading,actions=state?.actions||[],can=a=>actions.includes(a),kind=uploadKind(state);
 let validReading=false;try{meterWh(reading);validReading=true;}catch{}
 return <main className="wh-charge wh-host-charge"><Link to="/host/bookings">← Host bookings</Link>
 <header><div><p className="wh-charge-eyebrow"><Zap size={16}/> WattHood charging</p><h1>Manage charging session</h1></div><button disabled={busy} onClick={()=>run()}><RefreshCw size={16}/> Refresh</button></header>
 {error&&<p role="alert" className="wh-charge-error">{error}</p>}{busy&&<p role="status">Updating charging information…</p>}
 {state&&<><section className="wh-charge-card wh-charge-hero"><BatteryCharging size={48}/><h2>{s?s.status.replaceAll('_',' '):'Awaiting driver check-in'}</h2><strong>{kwh(s?.status==='completed'?s.energyConsumedWh:progress?.energyWh)}</strong><p>Verified manual meter consumption</p></section>
 {import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT==='true' &&
   ['confirmed','in_progress','completed'].includes(state.booking.status) &&
   <BookingContact bookingId={bookingId} role="host" />}
 <section className="wh-charge-grid"><div className="wh-charge-card"><p>Electricity rate</p><strong>{money(s?.pricePerKWhPaise)}/kWh</strong></div><div className="wh-charge-card"><p>Electricity subtotal</p><strong>{money(s?.status==='completed'?s.electricityCostPaise:progress?.electricityCostPaise)}</strong></div>{progress&&<div className="wh-charge-card"><p>Duration at last refresh</p><strong>{Math.floor(progress.durationSeconds/60)} min</strong></div>}</section>
 <section className="wh-charge-card wh-charge-actions"><h2><ShieldCheck size={22}/> Host actions</h2>
 {can('verify_authorization')&&<form className="wh-host-charge-form" onSubmit={e=>{e.preventDefault();run('verifyAuthorization');}}><label htmlFor="wh-host-token">Driver authorization token</label><input id="wh-host-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={e=>setToken(e.target.value)} disabled={busy} maxLength={80}/><button disabled={busy||!validHostToken(token)}>Verify authorization</button></form>}
 {kind&&<form className="wh-host-charge-form" onSubmit={e=>{e.preventDefault();run('submitReading');}}><h3>Submit {kind} meter reading</h3><label htmlFor="wh-host-reading">Cumulative EV meter reading (kWh)</label><input id="wh-host-reading" inputMode="decimal" value={reading} onChange={e=>setReading(e.target.value)} disabled={busy} placeholder="1450.200" maxLength={18}/><p>Use the EV-specific meter, not the household total.</p><label htmlFor="wh-host-photo"><Camera size={18}/> Meter photograph (JPEG/PNG, max 2 MiB)</label><input ref={input} id="wh-host-photo" type="file" accept="image/jpeg,image/png" disabled={busy} onChange={e=>setFile(e.target.files?.[0]||null)}/>{file&&!validMeterFile(file)&&<p role="alert">Select a supported image no larger than 2 MiB.</p>}<button disabled={busy||!validReading||!validMeterFile(file)}>Submit for driver verification</button></form>}
 {r&&<div className="wh-charge-reading"><h3>Pending {r.kind} reading</h3><strong>{kwh(r.readingWh)}</strong><p>Waiting for independent driver verification. Refresh after the driver responds.</p></div>}
 {can('start')&&<button disabled={busy} onClick={()=>{if(window.confirm('Confirm the EV and charger are ready for safe manual operation. Record session start?'))run('start');}}>Start session</button>}
 {can('stop')&&<button className="wh-charge-danger" disabled={busy} onClick={()=>{if(window.confirm('Stop physical charging manually first. Record session stop now?'))run('stop');}}>Stop session</button>}
 {can('complete')&&<button disabled={busy} onClick={()=>{if(window.confirm('Confirm physical charging has stopped and the vehicle is disconnected. Complete session?'))run('complete');}}>Complete session</button>}
 {!actions.some(a=>a!=='progress')&&!r&&<p>{s?.status==='completed'?'Session completed.':s?.status==='disputed'?'Operations review required.':'No action currently available. Refresh to check for updates.'}</p>}
 </section><p className="wh-charge-note">Manual charging only. Electricity subtotal excludes convenience fee and payment collection.</p></>}
 </main>;
}
