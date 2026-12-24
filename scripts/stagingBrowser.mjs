import {spawn} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {admin,customer} from './stagingRouting.mjs';

export function launchOptions(profile,cert) {
  const publicKey=new X509Certificate(cert).publicKey.export({format:'der',type:'spki'});
  const pin=createHash('sha256').update(publicKey).digest('base64');
  return ['--headless','--lang=en-US','--remote-debugging-pipe','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--disable-background-mode','--disable-component-update',
    '--metrics-recording-only','--disable-breakpad','--disable-domain-reliability',
    '--disable-sync','--disable-extensions','--disable-gpu','--no-proxy-server',
    '--user-data-dir='+profile,'--ignore-certificate-errors-spki-list='+pin,
    '--host-resolver-rules=MAP '+customer+' 127.0.0.1, MAP '+admin+' 127.0.0.1, MAP * ~NOTFOUND',
    'about:blank'];
}

export function childEnvironment(env) {
  const result={};
  for (const name of ['SystemRoot','WINDIR','SystemDrive','PATH','HOME','USERPROFILE','APPDATA',
    'LOCALAPPDATA','ProgramFiles','ProgramFiles(x86)','TEMP','TMP','TMPDIR','LANG','LD_LIBRARY_PATH']) {
    if (env[name]) result[name]=env[name];
  }
  return result;
}

// Chromium speaks null-separated JSON on two inherited pipes. Never open a debugger port.
export function channel(input,output,onEvent) {
  const pending=new Map();
  let serial=0,buffer='',closed=false;
  function close() {
    closed=true;
    for (const task of pending.values()) {
      clearTimeout(task.timer);
      task.reject(new Error('Browser pipe closed'));
    }
    pending.clear();
  }
  input.setEncoding('utf8');
  input.on('error',close);
  output.on('error',close);
  input.on('end',close);
  input.on('data',chunk=>{
    if (closed) return;
    buffer+=chunk;
    if (buffer.length>4_000_000) return close();
    let end;
    while ((end=buffer.indexOf('\0'))>=0) {
      try {
        const msg=JSON.parse(buffer.slice(0,end));
        buffer=buffer.slice(end+1);
        if (msg.method) { onEvent(msg); continue; }
        const task=pending.get(msg.id);
        if (!task) continue;
        clearTimeout(task.timer);
        pending.delete(msg.id);
        if (msg.error) task.reject(new Error('Browser command rejected'));
        else task.resolve(msg.result);
      } catch { return close(); }
    }
  });
  function send(method,params={},sessionId) {
    return new Promise((resolve,reject)=>{
      if (closed) return reject(new Error('Browser closed'));
      const id=++serial;
      const timer=setTimeout(()=>{
        pending.delete(id);
        reject(new Error('Browser timeout'));
      },20000);
      pending.set(id,{resolve,reject,timer});
      output.write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  return {send,close};
}

export async function withBrowser(executable,cert,onEvent,checks) {
  if (!isAbsolute(executable) || !['chrome.exe','msedge.exe','chromium','chrome','google-chrome','chromium-browser']
    .includes(basename(executable).toLowerCase())) throw new Error('Invalid browser');
  const profile=await mkdtemp(join(tmpdir(),'WH309-'));
  let child,closed,pipe;
  try {
    child=spawn(executable,launchOptions(profile,cert),{env:childEnvironment(process.env),windowsHide:true,
      stdio:['ignore','ignore','ignore','pipe','pipe']});
    closed=new Promise(resolve=>child.once('close',resolve));
    child.on('error',()=>pipe?.close());
    pipe=channel(child.stdio[4],child.stdio[3],onEvent);
    const {targetId}=await pipe.send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await pipe.send('Target.attachToTarget',{targetId,flatten:true});
    const call=(method,params)=>pipe.send(method,params,sessionId);
    for (const domain of ['Page','Runtime','Log','Network']) await call(domain+'.enable');
    await checks(call,sessionId);
  } finally {
    if (child && closed) {
      if (child.pid && child.exitCode===null) {
        pipe?.send('Browser.close').catch(()=>{});
        if (!await Promise.race([closed.then(()=>true),delay(5000,false,{ref:false})])) child.kill();
      }
      pipe?.close();
      await closed;
    }
    await rm(profile,{recursive:true,force:true,maxRetries:12,retryDelay:250});
  }
}

export const stale='/assets/expired-0123dead.js';
export function expectedDenial(url,port) {
  return ['https://'+customer+':'+port+'/api/v1/auth/refresh','https://'+customer+':'+port+'/api/v1/auth/login',
    'https://'+admin+':'+port+'/api/v1/admin/auth/login','https://'+customer+':'+port+stale].includes(url);
}

// Do not retain request bodies, authorization values or raw console text.
export function monitor(port) {
  const counts=new Map(),issues=new Set();
  const fonts=new Set();
  function accept({method,params}) {
    if (method==='Runtime.exceptionThrown') issues.add('script exception');
    if (method==='Runtime.consoleAPICalled' && ['error','assert'].includes(params.type)) issues.add('console error');
    if (method==='Log.entryAdded' && params.entry.level==='error') {
      const {source,text,url}=params.entry;
      if (source!=='network' || !expectedDenial(url,port) || !/\b404\b/.test(text)) issues.add('unexpected browser log');
    }
    if (method==='Network.responseReceived') {
      const {url,status}=params.response;
      if (status===200 && params.type==='Font') {
        const u=new URL(url);
        if (u.protocol==='https:' && [customer,admin].includes(u.hostname) &&
            u.port===String(port) && /^\/assets\/wh-jakarta-latin-[A-Za-z0-9_-]{8,}\.woff2$/.test(u.pathname) &&
            params.response.mimeType==='font/woff2') fonts.add(u.hostname);
        else if(!/^\/assets\/wh-jakarta-(latin-ext|vietnamese)-[A-Za-z0-9_-]{8,}\.woff2$/.test(u.pathname))
          issues.add('unexpected font');
      }
      if (status===404 && expectedDenial(url,port)) counts.set(url,1+(counts.get(url)??0));
      else if (status>=400 || expectedDenial(url,port)) issues.add('unexpected response');
    }
    if (method==='Network.requestWillBeSent') {
      const {url,method:verb}=params.request;
      if (url.startsWith('data:') || url==='about:blank') return;
      const target=new URL(url);
      if (target.protocol!=='https:' || ![admin,customer].includes(target.hostname) ||
          target.port!==String(port)) issues.add('external request');
      if (target.pathname.startsWith('/api/') && (verb!=='POST' || !expectedDenial(url,port))) issues.add('unexpected API call');
    }
  }
  return {accept,count:url=>counts.get(url)??0,issues:()=>[...issues],fonts:()=>fonts.size};
}
