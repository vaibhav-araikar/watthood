import {watchContact} from './bookingContact.js';

// A single controller lives under the authenticated app, above its routes.
// Only a local Call or Accept action may create an audio context for speech.
export function createCallManager({request,voice,alerts,render,context,hidden,
    tab=crypto.randomUUID(),now=Date.now,watch=watchContact}) {
  const lifetime=new AbortController();
  let current=null,closed=false,scanning=false,epoch=0,paused=false;
  function paint(s,fields={}) {
    if(!closed&&current===s){
      Object.assign(s.view,fields);
      render({...s.view});
    }
  }
  function release(s){
    clearTimeout(s.timeout);
    alerts.stop();
    s.watch?.dispose();
    if(s.audio && s.audio.state!=='closed')s.audio.close().catch(()=>{});
    s.audio=null;s.controls=null;
  }
  function finish(s,note){
    if(!s||s!==current)return;
    current=null;
    epoch++;
    release(s);
    if(!closed)render(null,note);
  }
  function prepare(s){
    try{
      s.audio=context();
      s.audio.resume().catch(()=>{if(current===s)finish(s,'Audio unavailable. Try again.');});
      return true;
    }catch{finish(s,'Audio is unavailable in this browser.');return false;}
  }
  function onData(s,{data,pending,error}){
    if(s!==current||closed)return;
    if(error)return finish(s,s.joining?'Call disconnected. Check microphone access and your connection.':'Call unavailable. Please try again.');
    if(!data||pending)return;
    if(s.abandon)return finish(s,'Call ended.');
    const call=data.call;
    if(!call||!['outgoing','incoming','accepted'].includes(call.state) ||
       (s.callId && s.callId!==call.id))return finish(s,
      s.view.stage==='outgoing'?'Call declined or unanswered.':'Call ended.');
    s.callId=call.id;
    if(call.state==='incoming'){
      if(!s.invited)return finish(s,'Incoming call. Please answer from the alert.');
      if(!s.answering){
        paint(s,{stage:'incoming'});
        alerts.start(call.id);
      }
    }else if(call.state==='outgoing'){
      if(s.invited)return finish(s,'Call changed.');
      paint(s,{stage:'outgoing'});
      alerts.start(call.id,true);
    }else if(!s.joining){
      if(!s.audio || hidden() || (s.invited&&!s.answering))return finish(s,'Call ended.');
      s.joining=true;
      clearTimeout(s.timeout);
      alerts.stop();
      paint(s,{stage:'joining'});
      s.timeout=setTimeout(()=>finish(s,'No audio connection. Try again.'),30000);
      queueMicrotask(()=>{if(s===current)void s.watch.connect();});
    }
  }
  function begin(id,role,invite){
    if(closed||current||paused||(!invite&&hidden())||!/^[0-9a-f]{24}$/.test(id)||
       !['driver','host'].includes(role))return;
    const s={id,invited:!!invite,callId:invite?.callId,view:{peer:role==='driver'?'Host':'Driver',
      stage:'dialing',muted:false,quiet:false,compact:false}};
    current=s;epoch++;
    if(!invite){
      if(!prepare(s))return;
      paint(s);
    }
    s.timeout=setTimeout(()=>finish(s,'No answer.'),invite?Math.min(30000,invite.remainingMs):32000);
    s.watch=watch({id,role,request,tab,firstCommand:invite?undefined:{action:'ring'},
      render:v=>onData(s,v),
      voice:options=>voice({...options,context:s.audio,
        onControls:c=>{if(s===current){s.controls=c;paint(s,{controls:true,devices:!!c.choose});}},
        onConnected:()=>{
          if(s!==current||!s.controls)return;
          clearTimeout(s.timeout);
          paint(s,{stage:'live',connectedAt:now()});
        }
      })});
    return s.watch.first;
  }
  async function scan(){
    if(closed||current||scanning||paused)return;
    const ticket=epoch;
    scanning=true;
    try{
      const {invite}=await request('callInbox',{tab},lifetime.signal);
      if(closed||ticket!==epoch||current||!invite)return;
      if(!Number.isFinite(invite.remainingMs)||invite.remainingMs<=0||
          !/^[0-9a-f-]{36}$/.test(invite.callId))return;
      return begin(invite.bookingId,invite.role,invite);
    }catch{/* A failed poll never grants access or starts a call. */}
    finally{scanning=false;}
  }
  async function act(action){
    const s=current;
    if(!s||closed)return;
    const view=s.view;
    if(action==='accept'||action==='decline'){
      if(view.stage!=='incoming'||s.answering||hidden())return;
      s.answering=true;
      alerts.stop();
      if(action==='accept'){
        if(!prepare(s))return;
        clearTimeout(s.timeout);
        s.timeout=setTimeout(()=>finish(s,'Answer timed out.'),8000);
        paint(s,{stage:'answering'});
      }else paint(s,{stage:'ending'});
      await s.watch.update({action,callId:s.callId});
      return;
    }
    if(action==='end'){
      // If a command is in flight, wait for its new call id before sending
      // hangup. Never start audio for a cancelled command.
      if(view.stage==='dialing'||view.stage==='answering'){
        s.abandon=true;
        paint(s,{stage:'ending'});
        return;
      }
      // dispose aborts capture synchronously. The booking controller sends hangup.
      finish(s,'Call ended.');
      return;
    }
    if(action==='expand'){paint(s,{compact:false});return;}
    if(action==='minimize'&&view.stage==='live'){paint(s,{compact:true});return;}
    if(!s.controls)return;
    if(action==='mute'){s.controls.mute(!view.muted);paint(s,{muted:!view.muted});}
    if(action==='sound'){s.controls.quiet(!view.quiet);paint(s,{quiet:!view.quiet});}
    if(action==='device'&&s.controls.choose&&!view.choosing){
      paint(s,{choosing:true,info:''});
      try{await s.controls.choose();paint(s,{choosing:false,info:'Audio output selected.'});}
      catch{paint(s,{choosing:false,info:'Audio output unchanged.'});}
    }
  }
  function visibility(){
    if(hidden()){
      if(current && !['incoming','ending'].includes(current.view.stage))finish(current,'Call ended when you left WattHood.');
      else alerts.display();
    }else void scan();
  }
  const interval=setInterval(scan,2200);
  return {scan,dial:(id,role)=>begin(id,role,null),act,visibility,
    suspend(){paused=true;epoch++;finish(current,'Call ended.');},
    resume(){paused=false;void scan();},
    dispose(){
      if(closed)return;
      closed=true;clearInterval(interval);lifetime.abort();finish(current);alerts.dispose();
    }
  };
}
