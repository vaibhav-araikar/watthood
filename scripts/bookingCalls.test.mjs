import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createVoiceRelay} from '../backend/src/utils/bookingVoice.js';
import {validateCommand} from '../backend/src/utils/bookingPrivacy.js';
import {createCallManager} from '../frontend/src/utils/callManager.js';
import {createCallAlerts} from '../frontend/src/utils/callAlerts.js';
import {createCallView,duration} from '../frontend/src/utils/callView.js';
import {watchContact} from '../frontend/src/utils/bookingContact.js';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id='a'.repeat(24),other='b'.repeat(24);
const settle=()=>new Promise(done=>setImmediate(done));
const opposite=r=>r==='driver'?'host':'driver';
const sound=()=>({state:'running',close(){this.state='closed';return Promise.resolve();},resume:async()=>{}});
const seat=(role,tab=randomUUID())=>({id,user:role,role,session:role+'-s',recipient:opposite(role),binding:'pair',tab,voice:true});
function pair(t){
  const relay=createVoiceRelay();
  const db={voice:true};
  function user(role){
    const log={shown:[],starts:0,rings:0,hidden:false,muted:false,quiet:false,outputs:0};
    const tab=randomUUID();
    const ctx=seat(role,tab);
    const request=async(op,args,signal)=>{
      signal.throwIfAborted();
      assert.equal(args.tab,tab);
      if(op==='callInbox'){
        const invite=relay.incoming(role);
        return {invite:invite?{role,bookingId:id,callId:invite.callId,remainingMs:29000}:null};
      }
      assert.equal(args.id,id);assert.equal(op,'contact');
      if(log.networkDown)throw Error();
      return {role,call:relay.handle({...ctx,voice:db.voice},args.command)};
    };
    log.app=createCallManager({
      request,tab,hidden:()=>log.hidden,context:sound,
      alerts:{start:()=>log.rings++,stop(){},display(){log.background=true;},dispose(){}},
      render:value=>{log.view=value;log.shown.push(value?.stage);},
      watch:opts=>{log.watcher=watchContact(opts);return log.watcher;},
      voice:async opts=>{
        assert.ok(await opts.check());
        log.starts++;log.signal=opts.signal;
        if(log.deny)throw Error();
        opts.onControls({mute:b=>log.muted=b,quiet:b=>log.quiet=b,choose:async()=>{log.outputs++;}});
        log.firstAudio=opts.onConnected;
      }
    });
    log.update=async()=>{await log.watcher.update();await settle();};
    t.after(()=>log.app.dispose());
    return log;
  }
  const driver=user('driver'),host=user('host');
  return {driver,host,db,relay};
}
async function connected(t){
  const p=pair(t);
  await p.driver.app.dial(id,'driver');
  await p.host.app.scan();
  await p.host.app.act('accept');await settle();
  await p.driver.update();
  p.driver.firstAudio();p.host.firstAudio();
  return p;
}
for(const role of ['driver','host']){
  test(role+' calls in-app and peer sees one invitation with no microphone before accepting',async t=>{
    const users=pair(t),a=users[role],b=users[opposite(role)];
    await a.app.dial(id,role);await b.app.scan();await b.app.scan();
    assert.equal(a.view.stage,'outgoing');assert.equal(b.view.stage,'incoming');
    assert.equal(a.starts+b.starts,0);assert.equal(b.rings,1);
    await Promise.all([b.app.act('accept'),b.app.act('accept')]);await settle();
    await a.update();
    for(const log of [a,b]){
      assert.equal(log.starts,1);assert.equal(log.view.stage,'joining');
      assert.equal(log.view.connectedAt,undefined);
      log.firstAudio();assert.equal(log.view.stage,'live');
      assert.ok(log.view.connectedAt>0);
      assert.doesNotMatch(JSON.stringify(log.view),/address|phone|@|bookingId|session|[a-f]{24}/);
    }
    await a.app.act('end');await b.update();
    assert.ok(a.signal.aborted&&b.signal.aborted);assert.equal(a.view,null);assert.equal(b.view,null);
  });
}
test('decline never starts audio',async t=>{
  const {driver:d,host:h}=pair(t);
  await d.app.dial(id,'driver');await h.app.scan();await h.app.act('decline');await d.update();
  assert.equal(h.view,null);assert.equal(d.view,null);assert.equal(h.starts+d.starts,0);
});
test('sound, mute, output and minimize are independent, a second call stays out',async t=>{
  const {driver:d}=await connected(t);
  await d.app.act('mute');assert.ok(d.muted&&!d.quiet&&d.view.muted);
  await d.app.act('sound');assert.ok(d.muted&&d.quiet&&d.view.quiet);
  await d.app.act('device');assert.equal(d.outputs,1);
  await d.app.act('minimize');assert.ok(d.view.compact);
  await d.app.dial(other,'driver');assert.equal(d.starts,1);
  await d.app.act('expand');assert.equal(d.view.compact,false);
  await d.app.act('mute');await d.app.act('sound');
  assert.ok(!d.muted&&!d.quiet);
});
for(const why of ['booking ends','hidden','network error','sign out','page exit']){
  test(why+' stops capture and prevents a stale connected event',async t=>{
    const {driver:d,db}=await connected(t);
    if(why==='hidden'){d.hidden=true;d.app.visibility();}
    else if(why==='sign out')d.app.dispose();
    else if(why==='page exit')d.app.suspend();
    else{
      if(why==='booking ends')db.voice=false;else d.networkDown=true;
      await d.update();
    }
    assert.ok(d.signal.aborted);
    const count=d.shown.length;d.firstAudio();assert.equal(d.shown.length,count);
  });
}
test('microphone refusal never shows a connected timer and releases the other caller',async t=>{
  const {driver:d,host:h}=pair(t);h.deny=true;
  await d.app.dial(id,'driver');await h.app.scan();await h.app.act('accept');await settle();
  await d.update();assert.equal(h.view,null);assert.equal(d.view,null);
  assert.ok(!h.shown.includes('live'));
});
test('ring cancelled during request cannot leave an answerable invitation',async t=>{
  const {driver:d,relay}=pair(t);
  const first=d.app.dial(id,'driver');await d.app.act('end');await first;await settle();
  assert.equal(relay.incoming('host'),null);assert.equal(d.view,null);
});
test('repeated dialing across bookings and attempts to supply a destination fail',()=>{
  let ms=0;
  const r=createVoiceRelay(()=>ms);
  const d=seat('driver');
  for(const name of ['phone','to','recipient','number','url','peerId','email','hostId','caller']){
    assert.throws(()=>validateCommand({action:'ring',[name]:'fake'}));
  }
  r.handle(d,{action:'ring'});
  assert.equal(r.incoming('driver'),null);assert.equal(r.incoming('someone'),null);
  assert.throws(()=>r.handle({...d,id:other,recipient:'different'},{action:'ring'}));
  assert.throws(()=>r.handle({...d,id:other,user:'different'},{action:'ring'}));
  ms=30000;assert.equal(r.incoming('host'),null);
});
test('browser alerts need opt-in, contain no identity or URL and never answer on click',async t=>{
  let count=0,focus=0,closed=0,prompt=0,options,title,handle;
  class Notify{
    static permission='default';
    static async requestPermission(){prompt++;this.permission='granted';return 'granted';}
    constructor(name,config){title=name;options=config;count++;handle=this;}
    close(){closed++;}
  }
  const alerts=createCallAlerts({notify:Notify,focus:()=>focus++,hidden:()=>true,context:()=>{throw Error();}});
  t.after(()=>alerts.dispose());
  alerts.start('first');alerts.stop();
  assert.equal(count+prompt,0);
  assert.equal((await alerts.toggle()).enabled,true);assert.equal(prompt,1);
  alerts.start('second');alerts.start('second');alerts.display();
  assert.equal(count,1);assert.equal(title,'WattHood');
  assert.deepEqual(Object.keys(options).sort(),['body','silent','tag']);
  assert.doesNotMatch(JSON.stringify(options),/second|host|driver|https|tel:|@|\d/i);
  handle.onclick();assert.equal(focus,1);assert.ok(closed);
  alerts.stop();assert.equal(handle.onclick,null);
  await alerts.toggle();alerts.start('third');assert.equal(count,1);
});
test('notifications blocked or unsupported do not break incoming calls',async()=>{
  for(const notify of [undefined,{permission:'denied'},class Blocked{static permission='granted';constructor(){throw Error();}}]){
    const a=createCallAlerts({notify,hidden:()=>true,focus:()=>{},context:()=>{throw Error();}});
    try{await a.toggle();a.start('one');a.display();}finally{a.dispose();}
  }
});
test('real microphone controller sends silent bytes when muted and disconnects playback on exit',async()=>{
  let processor,controls,stopped=0,heard=0,played=0,selection,latest;
  const track={enabled:true,stop(){stopped++;},addEventListener(){}};
  const output={gain:{value:1},connect(){}};
  const ctx={resume:async()=>{},close:async()=>{},audioWorklet:{addModule:async()=>{}},
    setSinkId:async id=>{selection=id;},currentTime:0,createGain:()=>output,
    createMediaStreamSource:()=>({connect(){},disconnect(){}}),
    createBuffer:()=>({copyToChannel(){},duration:.4}),
    createBufferSource:()=>({connect:target=>assert.equal(target,output),start:()=>played++})};
  const code=read('frontend/src/utils/bookingVoice.js').replace(/^import captureUrl .*$/m,"const captureUrl='local';")
    .replace('export async function startVoice','async function startVoice');
  const start=runInNewContext(code+'\nstartVoice',{window:{isSecureContext:true},clearTimeout,setTimeout,
    navigator:{mediaDevices:{getUserMedia:async()=>({getAudioTracks:()=>[track],getTracks:()=>[track]}),
      selectAudioOutput:async()=>({deviceId:'test'})}},
    AudioWorkletNode:class{port={postMessage(){}};constructor(){processor=this;}disconnect(){}}
  });
  const ctl=new AbortController();
  try{
    await start({context:ctx,signal:ctl.signal,check:async()=>true,onControls:v=>controls=v,
      exchange:async data=>{latest=Buffer.from(data);return data;},onConnected:()=>heard++,onError:()=>assert.fail()});
    const deliver=()=>processor.port.onmessage({data:new Uint8Array(12800).fill(7).buffer});
    controls.mute(true);assert.equal(track.enabled,false);await deliver();
    assert.ok(latest.equals(Buffer.alloc(12800)));assert.equal(heard,1);assert.equal(played,1);
    controls.quiet(true);controls.mute(false);await deliver();
    assert.equal(track.enabled,true);assert.equal(latest[0],7);assert.equal(output.gain.value,0);assert.equal(played,1);
    controls.quiet(false);assert.equal(output.gain.value,1);
    await controls.choose();assert.equal(selection,'test');
  }finally{ctl.abort();}
  assert.equal(stopped,1);assert.equal(processor.port.onmessage,null);
});
test('audio thread clears a partially captured frame when mute starts',()=>{
  let Worklet,result;
  runInNewContext(read('frontend/src/utils/voiceCapture.js'),{sampleRate:48000,
    AudioWorkletProcessor:class{port={postMessage:b=>{result=b;}};},registerProcessor:(_,C)=>{Worklet=C;}});
  const processor=new Worklet();
  const input=[[new Float32Array(9600).fill(.7)]];
  processor.process(input);processor.port.onmessage({data:{muted:true}});processor.process(input);
  assert.ok(Buffer.from(result).equals(Buffer.alloc(12800)));
});
test('elapsed display has leading zeros and does not reset at an hour',()=>{
  assert.equal(duration(0),'00:00');assert.equal(duration(61000),'01:01');assert.equal(duration(3600000),'60:00');
});
test('call screen uses role labels, actual controls and no dialer link or personal contact fields',()=>{
  const events=[];
  class Node {
    children=[];dataset={};classList={add(){}};attrs={};
    constructor(tag){this.tag=tag;}
    append(...nodes){this.children.push(...nodes);}
    prepend(...nodes){this.children.unshift(...nodes);}
    setAttribute(k,v){this.attrs[k]=v;}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
    querySelectorAll(tag){return this.all().filter(n=>n.tag===tag);}
    querySelector(tag){return this.querySelectorAll(tag)[0];}
    focus(){} showModal(){this.open=true;}close(){this.open=false;}
    remove(){doc.body.children=doc.body.children.filter(n=>n!==this);}
  }
  const doc={body:new Node('body'),createElement:tag=>new Node(tag),createElementNS:(_,tag)=>new Node(tag)};
  const ui=createCallView(doc,a=>events.push(a));
  const press=()=>doc.body.querySelectorAll('button').forEach(b=>b.onclick());
  try{
    ui.render({stage:'incoming',peer:'5555555555'});press();
    assert.deepEqual(events,['decline','accept']);
    assert.ok(!doc.body.all().some(e=>e.tag==='a'||e.tag==='input'||/55555/.test(e.textContent)));
    const live={stage:'live',controls:true,peer:'Driver',devices:true,connectedAt:0};
    ui.render(live);press();ui.render({...live,compact:true});press();
    assert.deepEqual(events.slice(2),['minimize','mute','sound','device','end','expand','end']);
    assert.equal(doc.body.children.length,1);
  }finally{ui.dispose();}
  assert.equal(doc.body.children.length,0);
});
