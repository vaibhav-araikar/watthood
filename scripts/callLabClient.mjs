// Browser entry point for the disposable test origin only. No credentials in the URL.
import {createCallManager} from './callManager.js';
import {createCallView} from './callView.js';
import {createCallAlerts} from './callAlerts.js';
import {startVoice} from './bookingVoice.js';
import {bookingApi} from './booking.service.js';

window.startLab = ({id,role,token})=>{
  delete window.startLab;
  const stats={stage:'idle',captures:0,incoming:0,received:0,zero:0,nonzero:0,
    muted:false,quiet:false,compact:false,privacy:true,stopped:0};
  let audio,manager;
  const forbidden=value=>/900000000[123]|@example\.test|^tel:|^sms:|^mailto:/i.test(value);
  if(!window.isSecureContext||!navigator.mediaDevices)throw Error();
  // No native capture. The origin also has Permissions-Policy microphone=().
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async opts=>{
    if(!opts.audio||opts.video||!audio||stats.stage!=='joining')throw Error();
    const tone=audio.createOscillator(),dest=audio.createMediaStreamDestination();
    tone.frequency.value=role==='driver'?440:770;
    tone.connect(dest);tone.start();
    stats.captures++;
    const [track]=dest.stream.getAudioTracks();
    const stop=track.stop.bind(track);
    Object.defineProperty(track,'stop',{value:()=>{if(track.readyState==='live')stats.stopped++;stop();}});
    return dest.stream;
  }});
  const view=createCallView(document,act=>manager.act(act));
  const alerts=createCallAlerts({notify:null,context:()=>new AudioContext(),
    hidden:()=>document.hidden,focus:()=>{}});
  async function request(op,args,signal){
    if(!['callInbox','contact','voiceFrame'].includes(op)||args.id&&args.id!==id)throw Error();
    const data=await bookingApi[op](token,args,signal);
    if(op==='voiceFrame'){
      if(data){
        stats.received++;
        if(new Uint8Array(data).some(x=>x!==0))stats.nonzero++;
        else stats.zero++;
      }
    }else if(forbidden(JSON.stringify(data)))stats.privacy=false;
    return data;
  }
  manager=createCallManager({request,voice:startVoice,alerts,hidden:()=>document.hidden,
    context:()=>{audio=new AudioContext();return audio;},
    render:v=>{
      view.render(v);
      const next=v?.stage||'idle';
      if(next==='incoming'&&stats.stage!=='incoming')stats.incoming++;
      stats.stage=next;stats.muted=!!v?.muted;stats.quiet=!!v?.quiet;stats.compact=!!v?.compact;
      const root=document.querySelector('.whv-root');
      if(root&&(forbidden(root.textContent)||root.querySelector('a,input,textarea')))stats.privacy=false;
    }});
  document.getElementById('dial').onclick=()=>manager.dial(id,role);
  document.addEventListener('visibilitychange',manager.visibility);
  window.readLab=()=>({...stats,shown:document.querySelectorAll('.whv-root').length,
    clock:document.querySelector('.whv-clock')?.textContent||'',visible:!document.hidden});
  window.addEventListener('pagehide',()=>manager.dispose(),{once:true});
  return true;
};
