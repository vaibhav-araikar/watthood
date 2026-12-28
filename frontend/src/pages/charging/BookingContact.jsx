import {useEffect,useRef,useState} from 'react';
import {bookingRequest} from '../../utils/authStore.js';
import {watchContact} from '../../utils/bookingContact.js';
import {startVoice} from '../../utils/bookingVoice.js';
import './BookingContact.css';

export default function BookingContact({bookingId,role}) {
  const controller=useRef(null);
  const [{data,pending,phase,error},render]=useState({});
  const peer=role==='driver'?'host':'driver';
  useEffect(()=>{
    if(document.hidden || !window.isSecureContext || !crypto.randomUUID)return;
    const c=watchContact({id:bookingId,role,request:bookingRequest,voice:startVoice,render});
    controller.current=c;
    const close=()=>{controller.current=null;c.dispose();};
    const hide=()=>{if(document.hidden)close();};
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',close);
    return ()=>{
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',close);
      close();
    };
  },[bookingId,role]);
  const run=command=>controller.current?.update(command);
  const call=data?.call;
  const decide=action=>run({action,callId:call.id});
  return <section className="wh-charge-card wh-contact" aria-label="Private booking contact">
    <h2>{data?.chat?'Quick messages':'Private contact'}</h2>
    <p className="wh-contact-note">Only you and this {peer}. Phone numbers stay hidden.</p>
    {!data&&<p role="status">{error||'Checking contact access…'}</p>}
    {data&&!data.complete&&<>
      {call.state==='idle'&&<>
        <p>Both people need this booking open. Keep the charging screen visible during the call.</p>
        <button type="button" disabled={pending} onClick={()=>run({action:'ring'})}>Call {peer} in WattHood</button>
      </>}
      {call.state==='incoming'&&<>
        <p role="status">Incoming voice call from your {peer}</p>
        <div className="wh-contact-row">
          <button type="button" disabled={pending} onClick={()=>decide('accept')}>Accept call</button>
          <button type="button" disabled={pending} className="wh-contact-end" onClick={()=>decide('decline')}>Decline</button>
        </div>
      </>}
      {call.state==='busy'&&<p>Call open in another tab.</p>}
      {call.state==='outgoing'&&<p role="status">Calling your {peer}…</p>}
      {call.state==='accepted'&&<>
        <p role="status">{phase==='on'?'Microphone on':phase==='starting'?'Connecting microphone…':'Call accepted. Both people must connect their microphones.'}</p>
        <p>Keep numbers, passwords and private details out of the conversation.</p>
      </>}
      {['accepted','outgoing'].includes(call.state)&&<div className="wh-contact-row">
        {call.state==='accepted'&&phase==='off'&&<button type="button" disabled={pending} onClick={()=>controller.current?.connect()}>Connect microphone</button>}
        <button type="button" className="wh-contact-end" disabled={pending} onClick={()=>decide('hangup')}>End call</button>
      </div>}
      {call.state==='off'&&<p>Calls are unavailable for this booking.</p>}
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
