// No phone, name, booking label or room identifier is included in OS alerts.
export function createCallAlerts({notify,context,focus,hidden}) {
  let enabled=false,notice=null,ring=null,loop,tone,closed=false,version=0;
  function stop() {
    clearInterval(loop);
    ring=null;
    if(notice){notice.onclick=null;notice.close();notice=null;}
    if(tone){tone.close().catch(()=>{});tone=null;}
  }
  function chime(outgoing) {
    if(tone?.state!=='running')return;
    const notes=outgoing?[425,425]:[660,880,990];
    for(const [i,hz] of notes.entries()){
      const at=tone.currentTime+i*.20,osc=tone.createOscillator(),gain=tone.createGain();
      osc.frequency.value=hz;
      gain.gain.setValueAtTime(0,at);
      gain.gain.linearRampToValueAtTime(.045,at+.018);
      gain.gain.linearRampToValueAtTime(0,at+.17);
      osc.connect(gain);gain.connect(tone.destination);osc.start(at);osc.stop(at+.18);
    }
  }
  function display() {
    if(!enabled||!ring||ring.outgoing||notice||closed||!hidden())return;
    if(notify?.permission!=='granted')return;
    try {
      notice=new notify('WattHood',{body:'Incoming private call. Open WattHood to answer.',
        tag:'wh-incoming',silent:true});
      notice.onclick=()=>{focus();notice?.close();};
    }catch{/* The in-app dialog remains available. */}
  }
  function start(id,outgoing=false) {
    if(closed||ring?.id===id)return;
    stop();
    ring={id,outgoing};
    if(enabled||outgoing){
      try{
        tone=context();
        const active=tone;
        active.resume().then(()=>{if(active===tone)chime(outgoing);}).catch(()=>{});
        loop=setInterval(()=>{try{chime(outgoing);}catch{}},3000);
      }catch{}
    }
    display();
  }
  async function toggle(){
    const ticket=++version;
    enabled=!enabled;
    if(!enabled){stop();return {enabled:false,notice:'In-app alerts only.'};}
    let permission=notify?.permission;
    try{
      if(permission==='default')permission=await notify.requestPermission();
    }catch{permission='denied';}
    if(ticket!==version||closed)return null;
    return {enabled,notice:permission==='granted'
      ?'Ringtone and browser alerts enabled for this tab where supported.'
      :'In-app alerts on. Ringtone plays if allowed. Browser notifications unavailable.'};
  }
  return {start,stop,toggle,display,dispose(){closed=true;version++;stop();}};
}
