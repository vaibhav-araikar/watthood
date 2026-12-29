import {useLayoutEffect,useRef,useState} from 'react';
import {bookingRequest} from '../../utils/authStore.js';
import useAuth from '../../hooks/useAuth.js';
import {observeVisibleContact} from '../../utils/bookingContact.js';
import {useCalls} from './CallProvider.jsx';
import './BookingContact.css';

export default function BookingContact({bookingId,role}) {
  const {user,sessionGeneration,isAuthenticated,isVerified}=useAuth();
  if(!isAuthenticated||!isVerified||!user?.id)return null;
  const scope=JSON.stringify([user.id,sessionGeneration,bookingId,role]);
  return <ContactPanel key={scope} bookingId={bookingId} role={role}/>;
}

function ContactPanel({bookingId,role}) {
  const calls=useCalls();
  const controller=useRef(null);
  const [{data,pending,error},render]=useState({});
  const peer=role==='driver'?'host':'driver';
  useLayoutEffect(()=>{
    if(!window.isSecureContext||!window.crypto?.randomUUID){
      render({error:'Use a supported secure browser for private contact.'});
      return;
    }
    const c=observeVisibleContact({id:bookingId,role,request:bookingRequest,render});
    controller.current=c;
    return ()=>{
      controller.current=null;
      c.dispose();
    };
  },[bookingId,role]);
  const run=command=>controller.current?.update(command);
  const call=data?.call;
  return <section className="wh-charge-card wh-contact" aria-label="Private booking contact">
    <h2>{data?.chat?'Quick messages':'Private contact'}</h2>
    <p className="wh-contact-note">Only you and this {peer}. Phone numbers stay hidden.</p>
    {!data&&<p role="status">{error||'Checking contact access…'}</p>}
    {data&&!data.complete&&<>
      {call.state==='off'?<p>Calling is closed for this booking.</p>:<>
        <p>Voice stays in WattHood. Keep the app visible while talking.</p>
        <div className="wh-contact-row">
          {call.state==='idle'&&!calls.busy&&<button type="button" disabled={pending}
            onClick={()=>calls.dial(bookingId,role)}>Call {peer}</button>}
          {calls.busy&&<button type="button" onClick={calls.expand}>Return to call</button>}
          {!calls.busy&&call.state==='incoming'&&<button type="button" onClick={calls.check}>Show incoming call</button>}
          {!calls.busy&&call.state==='busy'&&<p>Call active in another tab.</p>}
          <button type="button" className="wh-call-alerts" onClick={calls.alerts}
            aria-pressed={calls.enabled}>{calls.enabled?'Turn off extra alerts':'Enable call alerts'}</button>
        </div>
        <p className="wh-contact-note" role="status">{calls.notice}</p>
      </>}
      <p className="wh-contact-note">Quick messages unlock after completion and both end confirmations.</p>
    </>}
    {data?.complete&&!data.chat&&<>
      <p role="status">{data.confirmed?'You confirmed. Waiting for the '+peer+' to confirm.':'Session completed. Both people must confirm charging ended to use quick messages.'}</p>
      {!data.confirmed&&<button type="button" disabled={pending} onClick={()=>run({action:'confirmEnd',sessionId:data.sessionId})}>I confirm charging ended</button>}
    </>}
    {data?.complete&&data.chat&&<>
      <ol aria-label="Messages for this session" aria-live="polite">
        {data.messages.map((m,i)=><li key={i} data-own={m.sender===role}>
          <strong>{m.sender===role?'You':peer==='host'?'Host':'Driver'}</strong>{m.text}
        </li>)}
      </ol>
      <p>{Object.keys(data.choices).length?'Choose a message to send':'Message limit reached for this session.'}</p>
      <div className="wh-contact-row">
        {Object.entries(data.choices).map(([code,text])=><button key={code} type="button" disabled={pending}
          onClick={()=>run({action:'send',code,sessionId:data.sessionId,sequence:data.messages.length})}>{text}</button>)}
      </div>
    </>}
  </section>;
}
