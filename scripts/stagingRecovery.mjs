// Read-only planning and synthetic verification. No live backup or restore mode.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assess} from './stagingReadiness.mjs';
import {rehearse} from './stagingRecoveryDrill.mjs';

function requirePass(ok){if(!ok)throw new Error('Recovery review incomplete');}

// Compare UTC minute offsets from one timeline. Unknown goals remain undecided.
export function evaluateWindow({point,incident,validated,rpo=null,rto=null}){
  const minutes=n=>Number.isSafeInteger(n) && n>=0;
  requirePass([point,incident,validated].every(minutes) && point<=incident && incident<=validated);
  requirePass([rpo,rto].every(n=>n===null || minutes(n)));
  const lossWindow=incident-point;
  const elapsed=validated-incident;
  return {lossWindow,elapsed,withinRpo:rpo===null?null:lossWindow<=rpo,withinRto:rto===null?null:elapsed<=rto};
}

export function planning(extraMonthlyInr=null){
  requirePass(extraMonthlyInr===null || (Number.isSafeInteger(extraMonthlyInr) &&
    extraMonthlyInr>=0 && extraMonthlyInr<=1000000));
  const raw=readFileSync(new URL('./stagingReadiness.example.json',import.meta.url),'utf8');
  const previous=assess(raw);
  requirePass(previous.backend==='off' && previous.atlas==='disconnected' && !previous.canProvision &&
    previous.authorizedInr===0 && previous.release==='HOLD' && previous.monthlyCeilingInr===2500);
  const input=JSON.parse(raw);
  const amounts=[input.awsExistingInr,input.atlasMonthlyInr,input.otherInr,extraMonthlyInr];
  const known=amounts.reduce((n,value)=>n+(value??0),0);
  const estimates=previous.scenarios.map(n=>n+known);
  return {
    reportedBackups:'inactive',liveBackupVerified:false,liveRestoreVerified:false,
    rpoMinutes:null,rtoMinutes:null,retentionDays:null,ownerConfirmed:false,
    ceilingInr:previous.monthlyCeilingInr,combinedInr:amounts.includes(null)?null:estimates,
    highEstimateOverCeiling:estimates.some(n=>n>previous.monthlyCeilingInr),
    regionMismatch:previous.regionMismatch,authorizedInr:0,canProvision:false,release:'HOLD'
  };
}

function verify(){
  const cwd=fileURLToPath(new URL('./',import.meta.url));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
  const run=args=>spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:180000,
    stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:2*1024*1024});
  const prior=run(['backendLogging.mjs','--verify']);
  requirePass(!prior.error && prior.status===0);
  for(const line of ['PASS: stagingHost 24/24','PASS: stagingAwsPlan 14/14','PASS: stagingReadiness 13/13',
    'PASS: backendConfiguration 32/32','PASS: backendLogging 20/20']){
    requirePass(prior.stdout.split(/\r?\n/).includes(line));
    console.log(line);
  }
  const result=run(['--test','--test-reporter=tap','stagingRecovery.test.mjs']);
  const tap=result.stdout??'';
  const failures=[...tap.matchAll(/^not ok (\d{1,3})\b/gm)].map(match=>match[1]);
  if(failures.length)console.error('Check recovery case numbers '+failures.join(', '));
  const count=label=>Number(tap.match(new RegExp('^# '+label+' ([0-9]+)\\r?$','m'))?.[1]);
  requirePass(!result.error && result.status===0 && !failures.length && count('tests')===24 &&
    count('pass')===24 && ['fail','skipped','cancelled','todo'].every(k=>count(k)===0));
  console.log('PASS: stagingRecovery 24/24');
}

if(import.meta.main){
  try{
    const args=process.argv.slice(2);
    requirePass(args.length===0 || (args.length===1 && args[0]==='--verify'));
    const plan=planning();
    if(args.length)verify();
    const trial=rehearse();
    console.log('PASS: synthetic restore in memory | '+trial.collections+' collections | '+trial.secondary+
      ' secondary indexes | '+trial.rows+' sample rows | '+trial.heldSlots+' held slots.');
    console.log('PASS: damage and interruption rejected. Outbox held. External evidence unverified.');
    console.log('HOLD: Atlas backups reported inactive. No live backup or restore verified.');
    console.log('HOLD: owner, RPO, RTO, retention, storage and cost pending. Combined INR UNKNOWN | ceiling '+plan.ceilingInr+'.');
    console.log('PASS: Step 318 offline rehearsal only. Backend off | Atlas disconnected | Authorized INR 0 | RELEASE HOLD.');
  }catch{
    console.error('FAIL: Step 318 offline rehearsal. Stop and review. Do not commit. RELEASE HOLD.');
    process.exitCode=1;
  }
}
