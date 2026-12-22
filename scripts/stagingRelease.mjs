// Offline release evidence only. No argument or result grants deployment permission.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {assess} from './stagingReadiness.mjs';
import {planning} from './stagingRecovery.mjs';
import {scenarios} from './stagingMonitoring.mjs';
import {exercise} from './stagingReleaseDrill.mjs';

function requirePass(ok){if(!ok)throw new Error('Release rehearsal incomplete');}
export function readiness(){
  const raw=readFileSync(new URL('./stagingReadiness.example.json',import.meta.url),'utf8');
  const input=JSON.parse(raw);
  const baseline=assess(raw);
  const recovery=planning();
  const monitoring=scenarios();
  const {budget}=monitoring;
  requirePass(baseline.release==='HOLD' && baseline.canProvision===false && baseline.authorizedInr===0 &&
    baseline.backend==='off' && baseline.atlas==='disconnected' && baseline.health===502 &&
    recovery.release==='HOLD' && !recovery.canProvision && budget.authorized===0 && budget.ceiling===2500 &&
    budget.release==='HOLD' && monitoring.offline.every(row=>row.reason==='expected-offline'));
  // Only fixed descriptions leave this module. Earlier examples are historical inputs, never live evidence.
  const stages={preview:[],runtime:[],release:[]};
  if(baseline.regionMismatch)stages.preview.push('AWS region decision and account eligibility');
  if(budget.total===null || budget.aboveWithKnownAmounts)stages.preview.push('Combined bill, credits and budget alert');
  if(!input.domainControl || !input.privateDnsTested || !input.trustedTlsTested)
    stages.preview.push('Domain control, private DNS and trusted certificates');
  if(!input.privateClientTested || !input.stopAndRevokeTested)
    stages.preview.push('Owner-only access, shutdown and access revocation');
  stages.preview.push('Owners, dates, teardown and explicit provisioning approval',
    'Real web artifacts, independent prior pair and hosted switch evidence');
  stages.runtime.push('Linux service, restricted configuration and runtime approval',
    'Atlas connection, permissions, live indexes and separate migration decision');
  if(!recovery.liveBackupVerified || !recovery.liveRestoreVerified)
    stages.runtime.push('Approved backup, restore evidence and recovery objectives');
  stages.runtime.push('Live monitoring, delivery, incident owner and escalation');
  stages.release.push('Real client compatibility, browser checks and acceptance evidence',
    'Independent release decision and separate feature approvals');
  return {stages,project:baseline.project,proposal:baseline.proposal,ceiling:budget.ceiling,
    combined:budget.total,authorized:0,backend:'off',atlas:'disconnected',canProvision:false,release:'HOLD'};
}

function verify(){
  const cwd=fileURLToPath(new URL('./',import.meta.url));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
  const run=args=>spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:180000,
    stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:2*1024*1024});
  const prior=run(['stagingMonitoring.mjs','--verify']);
  requirePass(!prior.error && prior.status===0);
  for(const line of ['PASS: stagingHost 24/24','PASS: stagingAwsPlan 14/14','PASS: stagingReadiness 13/13',
    'PASS: backendConfiguration 32/32','PASS: backendLogging 20/20','PASS: stagingRecovery 24/24','PASS: stagingMonitoring 28/28']){
    requirePass(prior.stdout.split(/\r?\n/).includes(line));
    console.log(line);
  }
  const flags=typeof vm.SourceTextModule==='function'?[]:['--experimental-vm-modules'];
  const result=run([...flags,'--test','--test-reporter=tap','stagingRelease.cases.mjs']);
  const tap=result.stdout??'';
  const failures=[...tap.matchAll(/^not ok (\d{1,3})\b/gm)].map(match=>match[1]);
  if(failures.length)console.error('Check release case numbers '+failures.join(', '));
  const count=label=>Number(tap.match(new RegExp('^# '+label+' ([0-9]+)\\r?$','m'))?.[1]);
  requirePass(!result.error && result.status===0 && !failures.length && count('tests')===30 &&
    count('pass')===30 && ['fail','skipped','cancelled','todo'].every(k=>count(k)===0));
  console.log('PASS: stagingRelease 30/30');
}
if(import.meta.main){
  try{
    const args=process.argv.slice(2);
    requirePass(args.length===0 || (args.length===1 && args[0]==='--verify'));
    if(args.length)verify();
    const result=exercise();
    const report=readiness();
    requirePass(result.restored && result.traffic==='closed' && result.release===report.release);
    console.log('PASS: changed candidate detected. Both synthetic sites restored and rechecked together.');
    console.log('PASS: reviewed backend source fingerprint and index plan '+result.collections+'/'+result.indexes+'. No DB action.');
    for(const [stage,items] of Object.entries(report.stages)){
      console.log('HOLD: '+stage+' | '+items.length+' evidence groups');
      for(const item of items)console.log('  - '+item);
    }
    console.log('AWS example '+report.project+' | proposal '+report.proposal+' | deployment region unselected.');
    console.log('Monthly INR '+(report.combined?.join(' / ')??'UNKNOWN')+' | ceiling '+report.ceiling+' | authorized INR 0.');
    console.log('PASS: Step 320 offline rehearsal only. Backend off | Atlas disconnected | RELEASE HOLD.');
  }catch{
    console.error('FAIL: Step 320 rehearsal. Preserve current work and review the last suite. Do not commit. RELEASE HOLD.');
    process.exitCode=1;
  }
}
