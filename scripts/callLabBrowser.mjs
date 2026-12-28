import {spawn} from 'node:child_process';
import {readFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

export function findBrowser(env=process.env){
  const bases=[env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA].filter(Boolean);
  const paths=['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe']
    .flatMap(p=>bases.map(dir=>join(dir,p)));
  if(process.platform==='linux')paths.push('/usr/bin/google-chrome','/usr/bin/chromium');
  return paths.find(p=>existsSync(p));
}

// A small same-origin HTTP adapter supplies only the subset used by booking.service.js.
// There is no global app login, refresh interceptor, storage or external base URL.
const adapter=`async function request(url,body,cfg){
  if(!/^\\/bookings\\/(calls\\/incoming|[a-f0-9]{24}\\/contact(\\/audio)?)$/.test(url))throw Error();
  const bytes=cfg.responseType==='arraybuffer';
  const headers={...cfg.headers};
  if(body&&!bytes)headers['Content-Type']='application/json';
  const result=await fetch('/api/v1'+url,{method:body?'POST':'GET',headers,credentials:'omit',
    signal:AbortSignal.any([cfg.signal,AbortSignal.timeout(cfg.timeout)]),
    body:bytes?body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error'});
  if(!result.ok||!result.headers.get('cache-control')?.includes('no-store'))throw Error();
  return {status:result.status,data:bytes?await result.arrayBuffer():await result.json()};
}
export default {defaults:{baseURL:location.origin},get:(url,cfg)=>request(url,null,cfg),post:request};`;
export function pages(root){
  const files=new Map();
  const read=p=>readFileSync(join(root,'frontend/src',p),'utf8');
  const add=(url,text,type='text/javascript')=>files.set(url,{text,type});
  add('/',`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>WattHood local test</title>
<link rel="icon" href="data:,"><link rel="stylesheet" href="/bookingCall.css"></head>
<body><button type="button" id="dial">Call</button><script type="module" src="/client.js"></script></body></html>`,'text/html');
  add('/bookingCall.css',read('pages/charging/bookingCall.css'),'text/css');
  for(const name of ['callManager','bookingContact','callView','callAlerts','bookingVoice','voiceCapture'])
    add('/'+name+'.js',read('utils/'+name+'.js'));
  add('/voiceCapture.js?url&no-inline',"export default '/voiceCapture.js';");
  const service=read('services/booking.service.js');
  assert.match(service,/import\.meta\.env\.DEV/);
  assert.match(service,/import\.meta\.env\.VITE_BOOKING_CONTACT/);
  add('/booking.service.js',service.replaceAll('import.meta.env.DEV','true')
    .replaceAll('import.meta.env.VITE_BOOKING_CONTACT',"'true'"));
  add('/api.js',adapter);
  add('/client.js',readFileSync(new URL('./callLabClient.mjs',import.meta.url),'utf8'));
  return files;
}
export function localHeaders(port,req,res,next){
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+port||
      (req.headers.origin&&req.headers.origin!=='http://127.0.0.1:'+port))return res.sendStatus(403);
  res.set({'Cache-Control':'no-store','Permissions-Policy':'microphone=(), camera=(), geolocation=()',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  next();
}
export async function until(fn,ms=16000){
  const end=Date.now()+ms;
  do{if(await fn())return;await wait(100);}while(Date.now()<end);
  throw Error('State timeout');
}
async function profile({browser,tools,origin,id,stage},role,token,work){
  stage('opening '+role+' temporary Chromium profile');
  const dir=mkdtempSync(join(tmpdir(),'WattHood-346-'+role+'-'));
  let proc,closed,pipe,unexpected=false;
  try{
    proc=spawn(browser,['--headless','--no-first-run','--no-default-browser-check','--remote-debugging-pipe',
      '--disable-background-networking','--disable-background-mode','--disable-sync','--disable-extensions',
      '--disable-component-update','--disable-gpu','--disable-renderer-backgrounding','--mute-audio',
      '--disable-background-timer-throttling','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--user-data-dir='+dir,'about:blank'],{env:tools.childEnvironment(process.env),windowsHide:true,
        stdio:['ignore','ignore','ignore','pipe','pipe']});
    closed=new Promise(r=>proc.once('close',r));proc.on('error',()=>pipe?.close());
    pipe=tools.channel(proc.stdio[4],proc.stdio[3],e=>{
      if(e.method==='Runtime.exceptionThrown')unexpected=true;
      if(e.method==='Network.requestWillBeSent'){
        const url=e.params.request.url;
        if(!url.startsWith(origin+'/')&&!url.startsWith('data:')&&url!=='about:blank')unexpected=true;
      }
    });
    const {targetId}=await pipe.send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await pipe.send('Target.attachToTarget',{targetId,flatten:true});
    const send=(cmd,args)=>pipe.send(cmd,args,sessionId);
    for(const domain of ['Page','Runtime','Network'])await send(domain+'.enable');
    const mobile=role==='driver';
    await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1280,height:mobile?844:900,deviceScaleFactor:1,mobile});
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await send('Page.navigate',{url:origin+'/'});await send('Page.bringToFront');
    async function evaluate(expression){
      const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      assert.ok(!result.exceptionDetails&&!unexpected);
      return result.result.value;
    }
    stage('loading '+role+' call modules over loopback');
    await until(()=>evaluate('typeof window.startLab==="function"&&!document.hidden'));
    assert.equal(await evaluate('window.startLab('+JSON.stringify({id,role,token})+')'),true);
    const read=async()=>{
      const s=await evaluate('window.readLab()');
      assert.ok(s.privacy&&s.visible&&s.shown<=1);
      return s;
    };
    async function click(action){
      const css=action==='dial'?'#dial':'.whv-root [data-action="'+action+'"]';
      let point;
      await until(async()=>{
        point=await evaluate(`(()=>{
        const b=document.querySelector(${JSON.stringify(css)});
        if(!b||b.disabled)return null;
        const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        if(!b.contains(document.elementFromPoint(x,y)))return null;
        return {x,y};
      })()`);
        return Boolean(point);
      },3500);
      for(const type of ['mousePressed','mouseReleased'])
        await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
    await work({click,read,see:pred=>until(async()=>pred(await read()))});
    assert.ok(!unexpected);
  }finally{
    if(proc&&closed){
      if(proc.pid&&proc.exitCode===null){
        pipe?.send('Browser.close').catch(()=>{});
        if(!await Promise.race([closed.then(()=>true),wait(5000,false,{ref:false})]))proc.kill();
      }
      pipe?.close();await closed;
    }
    rmSync(dir,{recursive:true,force:true,maxRetries:12,retryDelay:250});
  }
}
export async function exerciseUI(o){
  const {stage}=o;
  const idle=s=>s.stage==='idle'&&s.shown===0;
  const live=s=>s.stage==='live'&&s.nonzero>0&&s.captures===1&&s.shown===1;
  await profile(o,'driver',o.driver,driver=>profile(o,'host',o.host,async host=>{
    stage('incoming call, decline and no pre-answer capture');
    await driver.click('dial');
    await driver.see(s=>s.stage==='outgoing');
    await host.see(s=>s.stage==='incoming'&&s.incoming===1);
    for(const p of [driver,host])assert.equal((await p.read()).captures,0);
    await host.click('decline');
    for(const p of [driver,host])await p.see(idle);
    console.log('PASS | driver to host | incoming in-app alert, decline, no capture');
    stage('host to driver, answer and two-way generated audio');
    await host.click('dial');
    await host.see(s=>s.stage==='outgoing');
    await driver.see(s=>s.stage==='incoming'&&s.incoming===1);
    await driver.click('accept');
    for(const p of [driver,host])await p.see(live);
    stage('mute silence and unmute recovery');
    await driver.click('mute');await driver.see(s=>s.muted);
    const base=(await host.read()).zero;
    await host.see(s=>s.zero>=base+2);
    const silent=await host.read();
    await driver.click('mute');await driver.see(s=>!s.muted);
    await host.see(s=>s.nonzero>silent.nonzero);
    stage('sound control, timer, compact and restored view');
    await host.click('sound');await host.see(s=>s.quiet);
    await host.click('sound');await host.see(s=>!s.quiet);
    await driver.click('minimize');await driver.see(s=>s.compact&&s.clock&&s.clock!=='00:00');
    await driver.click('expand');await driver.see(s=>!s.compact&&live(s));
    stage('end call and stop both generated audio tracks');
    await host.click('end');
    for(const p of [host,driver])await p.see(s=>idle(s)&&s.stopped===1);
    console.log('PASS | host to driver | answer, two-way generated PCM, mute, sound control, timer, minimize, return, end');
  }));
  console.log('PASS | both isolated browser profiles closed and removed');
}
