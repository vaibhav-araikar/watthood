// One controller per mounted, authenticated booking view. No local storage.
export function watchContact({id,role,request,voice,render,firstCommand,tab=crypto.randomUUID()}) {
  const lifetime = new AbortController();
  let data=null, mic=null, phase='off', pending=false, reading=false, version=0, closed=false;
  const api=(command,signal=lifetime.signal)=>request('contact',{id,tab,command},signal);
  function show(error='') {
    if(!closed) render({data,pending,phase,error});
  }
  function stop() {
    const active=mic;
    mic=null;
    phase='off';
    active?.abort();
  }
  function leave() {
    const call=data?.call;
    if(['accepted','outgoing'].includes(call?.state)){
      api({action:'hangup',callId:call.id},AbortSignal.timeout(3000)).catch(()=>{});
    }
  }
  function receive(next) {
    if(next?.role!==role || !next.call)throw Error('Booking changed');
    if(next.call.state!=='accepted'||next.call.id!==data?.call.id)stop();
    data=next;
  }
  async function update(command) {
    if(closed||pending||(!command&&reading))return;
    if(command){
      pending=true;
      if(command.action==='hangup')stop();
      show();
    }else reading=true;
    const ticket=++version;
    let message='';
    try {
      const next=await api(command);
      if(!closed&&ticket===version)receive(next);
    }catch{
      if(!closed&&ticket===version){
        stop();
        leave();
        data=null;
        message='Contact unavailable. Checking again shortly.';
      }
    }finally{
      if(command)pending=false;
      else reading=false;
      if(ticket===version)show(message);
    }
  }
  async function connect() {
    if(closed||pending||mic||data?.call.state!=='accepted')return;
    const callId=data.call.id;
    const current=new AbortController();
    mic=current;
    phase='starting';
    show();
    const failed=()=>{
      if(mic!==current)return;
      stop();
      leave();
      data=null;
      version++;
      show('Voice disconnected. Check microphone access before trying again.');
    };
    const signal=current.signal;
    try{
      await voice({signal,onError:failed,check:async()=>{
        const next=await api(undefined,signal);
        return mic===current && next.role===role && next.call.state==='accepted' && next.call.id===callId;
      },exchange:frame=>request('voiceFrame',{id,tab,callId,frame},signal)});
      if(mic===current){phase='on';show();}
    }catch{failed();}
  }
  const timer=setInterval(()=>update(),2200);
  const first=update(firstCommand);
  return {first,update,connect,dispose(){
    if(closed)return;
    closed=true;
    clearInterval(timer);
    stop();
    lifetime.abort();
    leave();
    data=null;
  }};
}

// Own only the booking panel. Calls and microphone gestures belong to CallProvider.
export function observeVisibleContact({id,role,request,render,doc=document,win=window}) {
  let active=null,away=false,disposed=false,version=0,ready=false;
  function sync(){
    if(disposed)return;
    if(doc.hidden||away){
      version++;
      ready=false;
      const previous=active;
      active=null;
      previous?.dispose();
      render({});
      return;
    }
    if(active)return;
    const ticket=++version;
    active=watchContact({id,role,request,render(value){
      if(disposed||ticket!==version||doc.hidden||away)return;
      ready=!!value.data&&!value.error&&!value.pending;
      render(value);
    }});
  }
  function hide(){away=true;sync();}
  function show(){away=false;sync();}
  doc.addEventListener('visibilitychange',sync);
  win.addEventListener('pagehide',hide);
  win.addEventListener('pageshow',show);
  sync();
  return {
    update(command){
      if(disposed||away||doc.hidden||!ready||!['confirmEnd','send'].includes(command?.action))return;
      return active?.update(command);
    },
    dispose(){
      if(disposed)return;
      disposed=true;
      doc.removeEventListener('visibilitychange',sync);
      win.removeEventListener('pagehide',hide);
      win.removeEventListener('pageshow',show);
      active?.dispose();
      active=null;
    }
  };
}
