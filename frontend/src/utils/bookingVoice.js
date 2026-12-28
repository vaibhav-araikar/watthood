import captureUrl from './voiceCapture.js?url&no-inline';

// Playback may be unlocked by the Call or Accept gesture. Capture still
// requires an accepted call and a fresh server check after the permission prompt.
export async function startVoice({signal,check,exchange,onError,context,onControls,onConnected}) {
  if(!window.isSecureContext || signal.aborted) throw Error('Secure context required');
  const ctx = context || new AudioContext();
  let stream,input,node,stopped=false,busy=false,next=0,timer;
  let muted=false,quiet=false,heard=false,output;
  const stop=()=>{
    if(stopped)return;
    stopped=true;
    clearTimeout(timer);
    signal.removeEventListener('abort',stop);
    if(node)node.port.onmessage=null;
    stream?.getTracks().forEach(t=>t.stop());
    node?.disconnect();input?.disconnect();
    ctx.close().catch(()=>{});
  };
  const fail=()=>{ if(!stopped){stop();onError();} };
  const watchdog=()=>{clearTimeout(timer);timer=setTimeout(fail,4200);};
  signal.addEventListener('abort',stop,{once:true});
  try {
    await ctx.resume();
    await ctx.audioWorklet.addModule(captureUrl);
    if(stopped||!await check()||stopped)throw Error();
    const captured=await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false
    });
    if(stopped){captured.getTracks().forEach(t=>t.stop());throw Error();}
    stream=captured;
    if(!await check()||stopped)throw Error();
    stream.getAudioTracks().forEach(t=>t.addEventListener('ended',fail,{once:true}));
    if(onControls){
      output=ctx.createGain();
      output.connect(ctx.destination);
      const pick=typeof ctx.setSinkId==='function' && typeof navigator.mediaDevices.selectAudioOutput==='function';
      onControls({
        mute(value){
          muted=Boolean(value);
          for(const track of stream.getAudioTracks())track.enabled=!muted;
          node?.port.postMessage({muted});
        },
        quiet(value){quiet=Boolean(value);output.gain.value=quiet?0:1;},
        choose:pick?async()=>{
          const device=await navigator.mediaDevices.selectAudioOutput();
          if(!stopped)await ctx.setSinkId(device.deviceId);
        }:null
      });
    }
    input=ctx.createMediaStreamSource(stream);
    node=new AudioWorkletNode(ctx,'watthood-capture',{numberOfOutputs:0});
    node.port.onmessage=async ({data})=>{
      if(stopped||busy)return;
      busy=true;
      try {
        if(muted)new Uint8Array(data).fill(0);
        const frame=await exchange(data);
        if(stopped)return;
        watchdog();
        if(!frame)return;
        if(!heard){heard=true;onConnected?.();}
        if(quiet)return;
        const samples=new Int16Array(frame);
        const buffer=ctx.createBuffer(1,samples.length,16000);
        buffer.copyToChannel(Float32Array.from(samples,s=>s/32768),0);
        const player=ctx.createBufferSource();
        player.buffer=buffer;player.connect(output||ctx.destination);
        next=Math.max(ctx.currentTime+0.015,next);
        if(next-ctx.currentTime<0.55){player.start(next);next+=buffer.duration;}
      } catch {fail();} finally {busy=false;}
    };
    input.connect(node);
    watchdog();
    return stop;
  } catch {stop();throw Error('Microphone unavailable');}
}
