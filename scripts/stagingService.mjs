// Local-only rehearsal controller. It never imports the application in the parent.
import {fork,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {on,once} from 'node:events';
import {readFileSync} from 'node:fs';
import {request} from 'node:http';
import {createConnection} from 'node:net';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';

const cwd=fileURLToPath(new URL('./',import.meta.url));
const linux=process.platform==='linux';
const normalDelivery=linux?'os':'ipc';
const loopback='127.0.0.1';
const childPath=fileURLToPath(new URL('./stagingServiceChild.mjs',import.meta.url));
const unit=new URL('./watthood-stage-rehearsal.service',import.meta.url);
const clean=re=>Object.fromEntries(Object.entries(process.env).filter(([k])=>re.test(k)));
const need=value=>{if(!value)throw new Error('Service rehearsal incomplete');};
const same=(a,b)=>need(isDeepStrictEqual(a,b));
const outcomes=['healthy','connect','primary','schema','index','lost','bind','disconnect'];
export function checkUnit(bytes){
  // Pin even comments and directive order. Only the checkout line ending may vary.
  const raw=bytes.toString('utf8');
  need(Buffer.from(raw).equals(bytes));
  need(createHash('sha256').update(raw.replaceAll('\r\n','\n')).digest('hex')===
    'c7e26f6e5362976261daff152d6b844aa6e0333114f2fa0237757fb21f6cd08c');
}
function probe(port,method,path,status){
  return new Promise((resolve,reject)=>{
    const req=request({hostname:loopback,port,method,path,agent:false,signal:AbortSignal.timeout(4000)},res=>{
      const chunks=[];
      let size=0;
      res.on('error',reject);
      res.on('data',b=>{
        size+=b.length;
        if(size>2048)res.destroy(new Error('Oversized test response'));
        else chunks.push(b);
      });
      res.on('end',()=>{
        try{
          need(res.complete && res.statusCode===status && res.headers['cache-control']==='no-store');
          need(res.headers['content-type']?.startsWith('application/json') && !res.headers['set-cookie']);
          const body=JSON.parse(Buffer.concat(chunks));
          if(status===404)same(body,{success:false,message:'Not found'});
          else{
            same(Object.keys(body).sort(),['database','message','success','timestamp']);
            need(body.success===true && body.database==='connected' && body.message==='WattHood backend is running');
            need(new Date(body.timestamp).toISOString()===body.timestamp);
          }
          resolve();
        }catch{reject(new Error('Unverified response'));}
      });
    });
    req.on('error',reject);
    req.end();
  });
}

export async function exercise(fault,signal='SIGTERM',delivery=normalDelivery){
  need(outcomes.includes(fault) && (signal==='SIGTERM'||signal==='SIGINT'));
  need(delivery==='ipc'||(linux&&delivery==='os'));
  const env=clean(/^(?:PATH|SYSTEMROOT|WINDIR|SYSTEMDRIVE|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|LANG)$/i);
  const child=fork(childPath,[fault],{
    execArgv:['--experimental-vm-modules'],env,cwd,windowsHide:true,
    stdio:['ignore','ignore','ignore','ipc']
  });
  const messages=on(child,'message',{close:['close']});
  const closed=new Promise(resolve=>{
    child.once('close',(code,sig)=>resolve([code,sig]));
    child.on('error',()=>{});
  });
  let socket,expired=false;
  const timer=setTimeout(()=>{
    expired=true;
    socket?.destroy();
    if(child.exitCode===null && child.signalCode===null)child.kill('SIGKILL');
  },20000);
  async function next(){
    const item=await messages.next();
    need(!item.done && !expired);
    return item.value[0];
  }
  try{
    const first=await next();
    if(fault!=='healthy' && fault!=='disconnect'){
      same(first,{kind:'refused',fault,binds:fault==='bind'?1:0});
      same(await closed,[1,null]);
      need(!expired);
      return 'refused';
    }
    const {port}=first;
    need(Number.isSafeInteger(port) && port>0 && port<=65535);
    same(first,{kind:'ready',port});
    await probe(port,'GET','/api/v1/health',200);
    await probe(port,'POST','/api/v1/auth/login',404);
    await probe(port,'GET','/api/v1/admin/operations',404);
    await probe(port,'GET','/api/v1/health?extra=1',404);
    child.send('arm');
    same(await next(),{kind:'armed'});
    socket=createConnection({host:loopback,port});
    let unexpected=false;
    const idleClosed=new Promise(resolve=>{
      socket.on('error',error=>{if(error.code!=='ECONNRESET')unexpected=true;});
      socket.once('close',resolve);
    });
    await once(socket,'connect',{signal:AbortSignal.timeout(4000)});
    same(await next(),{kind:'accepted'});
    need(!socket.destroyed);
    if(delivery==='os')need(child.kill(signal));
    else child.send(signal);
    const failed=fault==='disconnect';
    const kind=failed?'cleanup-failed':'stopped';
    same(await next(),{kind,signal,delivery});
    same(await closed,[failed?1:0,null]);
    await idleClosed;
    need(!expired && !unexpected && socket.destroyed);
    return kind;
  }finally{
    clearTimeout(timer);
    socket?.destroy();
    if(child.exitCode===null && child.signalCode===null)child.kill('SIGKILL');
    await closed;
    await messages.return();
  }
}

async function rehearse(){
  need(!Object.keys(process.env).some(k=>
    /^(?:WATTHOOD_|MONGODB_|STAGING_|CREDENTIALS_DIRECTORY$|JWT_|OTP_|PORT$|ADMIN_|BOOKING_|NODE_OPTIONS$|NODE_PATH$)/i.test(k)));
  checkUnit(readFileSync(unit));
  need(await exercise('index')==='refused');
  need(await exercise('healthy','SIGTERM')==='stopped');
  need(await exercise('healthy','SIGINT')==='stopped');
  console.log('PASS | isolated startup, closed routes and shutdown | '+normalDelivery+' | RELEASE HOLD');
}

let phase='mode';
function verify(){
  const env=clean(/^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i);
  const run=args=>spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',windowsHide:true,
    stdio:['ignore','pipe','pipe'],timeout:300000,maxBuffer:2097152});
  phase='existing credential and loopback checks';
  const prior=run(['stagingCredentialCheck.mjs','--verify']);
  const count=linux?106:103;
  if(prior.status!==0){
    const hint=/REVIEW \| ([a-zA-Z]+) \| case numbers ([0-9, ]+)/.exec(prior.stderr??'');
    if(hint)console.error('REVIEW | '+hint[1]+' | case numbers '+hint[2]);
  }
  need(!prior.error && prior.status===0 && prior.stdout.split(/\r?\n/).includes(
    'PASS | Step 334 local checks | '+count+'/'+count+' | generated inputs only'));
  console.log('PASS | Step 334 regression '+count+'/'+count);
  phase='isolated process and unit checks';
  const suite=run(['--test','--test-reporter=tap','stagingService.cases.mjs']);
  const text=suite.stdout??'';
  const failures=[...text.matchAll(/^not ok (\d+)\b/gm)].map(m=>m[1]);
  if(failures.length)console.error('REVIEW | service case numbers '+failures.join(', '));
  const stat=name=>Number(text.match(new RegExp('^# '+name+' (\\d+)\\r?$','m'))?.[1]);
  const added=linux?16:14;
  need(!suite.error && suite.status===0 && failures.length===0 && stat('tests')===added && stat('pass')===added);
  need(['fail','cancelled','skipped','todo'].every(key=>stat(key)===0));
  console.log('PASS | service rehearsal '+added+'/'+added+' | six startup refusals | idle connection closed');
  console.log(linux?'PASS | Linux child received SIGTERM and SIGINT plus IPC controls':
    'PASS | IPC shutdown controls only | native Linux signals not tested on this platform');
  console.log('PASS | Step 336 local service checks | '+(count+added)+'/'+(count+added));
  console.log('HOLD | Synthetic database. No installed service, deployment or Atlas access. Authorized INR 0.');
}

if(import.meta.main){
  try{
    need(process.argv.length===3);
    if(process.argv[2]==='--verify')verify();
    else{
      need(process.argv[2]==='--rehearse');
      phase='one-shot rehearsal';
      await rehearse();
    }
  }catch{
    console.error('STOP | '+phase+' | Keep existing files. RELEASE HOLD.');
    process.exitCode=1;
  }
}
