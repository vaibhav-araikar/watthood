import captureUrl from './voiceCapture.js?url&no-inline';

// Invoked on a deliberate "Connect microphone" only after peer acceptance.
export async function startVoice({signal,check,exchange,onError}) {
  if(!window.isSecureContext || signal.aborted) throw Error('Secure context required');
  const ctx = new AudioContext();
  let stream,input,node,stopped=false,busy=false,next=0,timer;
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
    input=ctx.createMediaStreamSource(stream);
    node=new AudioWorkletNode(ctx,'watthood-capture',{numberOfOutputs:0});
    node.port.onmessage=async ({data})=>{
      if(stopped||busy)return;
      busy=true;
      try {
        const frame=await exchange(data);
        if(stopped)return;
        watchdog();
        if(!frame)return;
        const samples=new Int16Array(frame);
        const buffer=ctx.createBuffer(1,samples.length,16000);
        buffer.copyToChannel(Float32Array.from(samples,s=>s/32768),0);
        const player=ctx.createBufferSource();
        player.buffer=buffer;player.connect(ctx.destination);
        next=Math.max(ctx.currentTime+0.015,next);
        if(next-ctx.currentTime<0.55){player.start(next);next+=buffer.duration;}
      } catch {fail();} finally {busy=false;}
    };
    input.connect(node);
    watchdog();
    return stop;
  } catch {stop();throw Error('Microphone unavailable');}
}
