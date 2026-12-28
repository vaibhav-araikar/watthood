// AudioWorklet runs entirely in the audio thread. Fixed duration and format
// prevent the application from sending filenames, metadata or arbitrary text.
class WattHoodCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples=new Int16Array(6400);
    this.muted=false;
    this.port.onmessage=({data})=>{
      this.muted=data?.muted===true;
      this.samples.fill(0);
      this.sum=0;
    };
    this.position=0;
    this.phase=0;
    this.sum=0;
    this.count=0;
  }
  process(inputs) {
    const input=inputs[0]?.[0];
    if(!input)return true;
    for(const sample of input) {
      this.sum+=this.muted?0:sample; this.count++;
      this.phase+=16000;
      if(this.phase<sampleRate)continue;
      this.phase-=sampleRate;
      this.samples[this.position++]=Math.round(32767*Math.max(-1,Math.min(1,this.sum/this.count)));
      this.sum=0;this.count=0;
      if(this.position===this.samples.length) {
        const frame=this.samples.buffer;
        this.port.postMessage(frame,[frame]);
        this.samples=new Int16Array(6400); this.position=0;
      }
    }
    return true;
  }
}
registerProcessor('watthood-capture',WattHoodCapture);
