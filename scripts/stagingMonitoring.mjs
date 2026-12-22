// Offline samples only. The CLI accepts no URLs, credentials, account identifiers or raw logs.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {assess} from './stagingReadiness.mjs';
import {planning} from './stagingRecovery.mjs';
import {route,monitor} from './stagingMonitoringPolicy.mjs';

const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
function requirePass(ok){if(!ok)throw new Error('Monitoring review incomplete');}

// Whole INR inputs are optional extra costs beyond the previous exercise.
export function budget(monitoring=null,recovery=null){
  const valid=n=>n===null || (Number.isSafeInteger(n) && n>=0 && n<=500000);
  requirePass(valid(monitoring) && valid(recovery));
  const plan=planning((monitoring??0)+(recovery??0));
  requirePass(!plan.canProvision && plan.authorizedInr===0 && plan.release==='HOLD');
  return {ceiling:plan.ceilingInr,authorized:plan.authorizedInr,release:plan.release,
    total:monitoring===null || recovery===null?null:plan.combinedInr,
    aboveWithKnownAmounts:plan.highEstimateOverCeiling};
}
export const start=Date.UTC(2026,0,1,12);
export function reply(status,at=start){
  const up=status===200;
  const body=status===502?{success:false,message:'Health unavailable'}:{
    success:up,message:up?'WattHood backend is running':'Database is unavailable',
    database:up?'connected':'disconnected',timestamp:new Date(at).toISOString()
  };
  return {method:'GET',path:route,trustedTls:true,elapsedMs:62,upstreamCalls:status===502?0:1,
    redirect:false,setCookie:false,mime:'application/json; charset=utf-8',cache:'no-store',status,raw:JSON.stringify(body)};
}
export const nominal=Object.freeze({instanceOk:true,cpuPct:25,memoryPct:58,diskPct:40,credits:50,certificateDays:60});

export function scenarios(){
  const config=read('./stagingHost.example.json');
  const input=read('./stagingReadiness.example.json');
  const prior=assess(JSON.stringify(input));
  requirePass(config.backend.path===route && config.backend.method==='GET' && !config.publish &&
    prior.backend==='off' && prior.atlas==='disconnected' && prior.health===502 && prior.release==='HOLD');
  const baseline=monitor('static');
  const offline=['customer','admin'].map(channel=>baseline(channel,start,reply(prior.health)));
  const mismatch=baseline('admin',start+60000,reply(200));
  const service=monitor('health-simulation');
  const database=[200,503,503,503,200,200].map((status,i)=>{
    const at=start+60000*i;
    return service('customer',at,reply(status,at));
  });
  const host=[40,92,96,96,75,60].map((diskPct,i)=>
    service('host',start+i*300000,{...nominal,diskPct}));
  const sequence='none,none,open,none,none,clear';
  requirePass(offline.every(o=>o.reason==='expected-offline' && !o.open) && mismatch.transition==='open' &&
    [database,host].every(rows=>rows.map(row=>row.transition).join(',')===sequence));
  return {offline,mismatch,database,host,budget:budget()};
}

function verify(){
  const cwd=fileURLToPath(new URL('./',import.meta.url));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
  const run=args=>spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:180000,
    stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:2*1024*1024});
  const prior=run(['stagingRecovery.mjs','--verify']);
  requirePass(!prior.error && prior.status===0);
  for(const line of ['PASS: stagingHost 24/24','PASS: stagingAwsPlan 14/14','PASS: stagingReadiness 13/13',
    'PASS: backendConfiguration 32/32','PASS: backendLogging 20/20','PASS: stagingRecovery 24/24']){
    requirePass(prior.stdout.split(/\r?\n/).includes(line));
    console.log(line);
  }
  const flags=typeof vm.SourceTextModule==='function'?[]:['--experimental-vm-modules'];
  const result=run([...flags,'--test','--test-reporter=tap','stagingMonitoring.cases.mjs']);
  const tap=result.stdout??'';
  const failures=[...tap.matchAll(/^not ok (\d{1,3})\b/gm)].map(match=>match[1]);
  if(failures.length)console.error('Check monitoring case numbers '+failures.join(', '));
  const count=label=>Number(tap.match(new RegExp('^# '+label+' ([0-9]+)\\r?$','m'))?.[1]);
  requirePass(!result.error && result.status===0 && !failures.length && count('tests')===28 &&
    count('pass')===28 && ['fail','skipped','cancelled','todo'].every(k=>count(k)===0));
  console.log('PASS: stagingMonitoring 28/28');
}
if(import.meta.main){
  try{
    const args=process.argv.slice(2);
    requirePass(args.length===0 || (args.length===1 && args[0]==='--verify'));
    if(args.length)verify();
    const report=scenarios();
    console.log('PASS: both static fixtures expect HTTP 502 with zero upstream calls. Unexpected upstream flagged.');
    console.log('PASS: database and disk incidents each opened once and cleared after two good samples.');
    console.log('HOLD: live data, alert owner, routing, thresholds and regional costs unverified.');
    console.log('Combined monthly INR UNKNOWN | ceiling '+report.budget.ceiling+' | authorized INR 0.');
    console.log('PASS: Step 319 offline monitoring only. No live probes or alerts. RELEASE HOLD.');
  }catch{
    console.error('FAIL: Step 319 offline monitoring. Review the last suite. Do not commit. RELEASE HOLD.');
    process.exitCode=1;
  }
}
