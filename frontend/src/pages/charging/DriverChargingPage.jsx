import {useEffect,useRef,useState} from 'react';
import {Link,useParams} from 'react-router';
import {Zap,ShieldCheck,BatteryCharging,RefreshCw} from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import {chargingRequest} from '../../utils/authStore.js';
import {parseDriverRecovery,evidenceMatches,kwh,money,chargingError} from '../../utils/driverCharging.js';
import './DriverChargingPage.css';
import BookingContact from './BookingContact.jsx';
export default function DriverChargingPage(){
 const {bookingId}=useParams(),{user,sessionGeneration}=useAuth();
 return <Charging key={`${user?.id}:${sessionGeneration}:${bookingId}`} bookingId={bookingId}/>;
}
function Charging({bookingId}){
 const [state,setState]=useState(null),[progress,setProgress]=useState(null),[secret,setSecret]=useState(null),[photo,setPhoto]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[now,setNow]=useState(Date.now());
 const active=useRef(null),url=useRef(null);
 function clearPhoto(){if(url.current)URL.revokeObjectURL(url.current);url.current=null;setPhoto(null);}
 function clearPrivate(){clearPhoto();setSecret(null);}
 async function recover(signal){
  const next=parseDriverRecovery(await chargingRequest('recovery',bookingId,signal),bookingId);
  if(signal.aborted)return;
  setState(next);setProgress(null);
  setSecret(old=>old&&next.authorization?.state==='active'&&next.session?.revision===old.revision&&old.expiresAt>Date.now()?old:null);
  if(next.actions.includes('progress')){
   const result=await chargingRequest('progress',{sessionId:next.session.id,revision:next.session.revision},signal);
   if(!signal.aborted)setProgress(result);
  }
 }
 async function run(op='refresh',accepted){
  if(active.current||document.hidden)return;
  const c=new AbortController();active.current=c;setBusy(true);setError('');
  try{
   const s=state?.session,r=state?.pendingReading,a={sessionId:s?.id,revision:s?.revision};
   if(op==='evidence'){
    clearPhoto();const e=await chargingRequest('evidence',{...a,kind:r.kind,readingId:r.id},c.signal);
    if(c.signal.aborted)return;
    if(!evidenceMatches(e,r))throw Error('Invalid evidence response');
    url.current=URL.createObjectURL(e.blob);setPhoto({url:url.current,digest:e.digest,readingId:r.id,revision:s.revision});return;
   }
   if(op==='verify'){
    if(!photo||photo.readingId!==r?.id||photo.revision!==s?.revision)throw Error('Evidence changed');
    await chargingRequest('verify',{...a,kind:r.kind,readingId:r.id,digest:photo.digest,accepted},c.signal);
   }else if(op==='checkIn')await chargingRequest(op,{bookingId,revision:state.booking.revision},c.signal);
   else if(op==='issue'){
    const x=await chargingRequest(op,a,c.signal);
    if(!c.signal.aborted&&/^[a-f0-9]{64}$/.test(x.token)&&Number.isSafeInteger(x.expiresAt))setSecret({token:x.token,expiresAt:x.expiresAt,revision:x.revision});
   }else if(['stop','complete'].includes(op))await chargingRequest(op,a,c.signal);
   clearPhoto();await recover(c.signal);
  }catch(e){if(!c.signal.aborted){clearPrivate();setState(null);setProgress(null);setError(chargingError(e));}}
  finally{if(active.current===c){active.current=null;if(!c.signal.aborted)setBusy(false);}}
 }
 useEffect(()=>{
  run();const timer=setInterval(()=>setNow(Date.now()),1000);
  function visibility(){if(document.hidden){active.current?.abort();active.current=null;clearPrivate();setState(null);setProgress(null);setBusy(false);}else run();}
  document.addEventListener('visibilitychange',visibility);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visibility);active.current?.abort();active.current=null;if(url.current)URL.revokeObjectURL(url.current);url.current=null;};
 },[]);
 useEffect(()=>{if(secret&&secret.expiresAt<=now)setSecret(null);},[now,secret]);
 const s=state?.session,r=state?.pendingReading,actions=state?.actions||[],can=a=>actions.includes(a);
 const verify=r&&can('verify_'+r.kind);
 return <main className="wh-charge"><Link to={`/bookings/${bookingId}`}>← Booking details</Link>
 <header><div><p className="wh-charge-eyebrow"><Zap size={16}/> WattHood charging</p><h1>Your charging session</h1></div><button disabled={busy} onClick={()=>run()}><RefreshCw size={16}/> Refresh</button></header>
 {error&&<p role="alert" className="wh-charge-error">{error}</p>}{busy&&<p role="status">Updating charging information…</p>}
 {state&&<><section className="wh-charge-card wh-charge-hero"><BatteryCharging size={48}/><h2>{s?s.status.replaceAll('_',' '):'Awaiting check-in'}</h2><strong>{kwh(s?.status==='completed'?s.energyConsumedWh:progress?.energyWh)}</strong><p>Verified manual meter consumption</p></section>
 {import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT==='true' &&
   ['confirmed','in_progress','completed'].includes(state.booking.status) &&
   <BookingContact bookingId={bookingId} role="driver" />}
 <section className="wh-charge-grid"><div className="wh-charge-card"><p>Electricity rate</p><strong>{money(s?.pricePerKWhPaise)}/kWh</strong></div><div className="wh-charge-card"><p>Electricity subtotal</p><strong>{money(s?.status==='completed'?s.electricityCostPaise:progress?.electricityCostPaise)}</strong></div>{progress&&<div className="wh-charge-card"><p>Duration at last refresh</p><strong>{Math.floor(progress.durationSeconds/60)} min</strong></div>}</section>
 <section className="wh-charge-card wh-charge-actions"><h2><ShieldCheck size={22}/> Session actions</h2>
 {can('check_in')&&<button disabled={busy} onClick={()=>run('checkIn')}>Check in at charger</button>}
 {can('issue_authorization')&&<button disabled={busy} onClick={()=>run('issue')}>Generate authorization token</button>}
 {secret&&secret.expiresAt>now&&<div className="wh-charge-secret"><p>Share only with your booked host. Expires in {Math.ceil((secret.expiresAt-now)/1000)} seconds.</p><code>{secret.token}</code><button disabled={busy} onClick={()=>setSecret(null)}>Hide token</button></div>}
 {state.authorization?.state==='active'&&!secret&&<p>Token is not recoverable. Refresh after expiry to check regeneration eligibility.</p>}
 {verify&&<div className="wh-charge-reading"><h3>Pending {r.kind} reading</h3><strong>{kwh(r.readingWh)}</strong><button disabled={busy} onClick={()=>run('evidence')}>View private meter evidence</button>{photo&&<><img src={photo.url} alt="Meter photograph submitted by host"/><p>Compare the photograph with the actual meter before confirming.</p><div className="wh-charge-buttons"><button disabled={busy} onClick={()=>run('verify',true)}>Confirm reading</button><button disabled={busy} className="wh-charge-danger" onClick={()=>run('verify',false)}>Dispute reading</button></div></>}</div>}
 {can('stop')&&<button className="wh-charge-danger" disabled={busy} onClick={()=>{if(window.confirm('Stop physical charging manually first. Record session stop now?'))run('stop');}}>Stop session</button>}
 {can('complete')&&<button disabled={busy} onClick={()=>{if(window.confirm('Confirm physical charging has stopped and the vehicle is disconnected. Complete session?'))run('complete');}}>Complete session</button>}
 {!actions.some(a=>a!=='progress')&&<p>{s?.status==='completed'?'Session completed.':s?.status==='disputed'?'Operations review required.':'No action currently available. Refresh to check for updates.'}</p>}
 </section><p className="wh-charge-note">Manual charging only. WattHood convenience fee and payment collection are not included. Refresh to retrieve verified progress.</p></>}
 </main>;
}
