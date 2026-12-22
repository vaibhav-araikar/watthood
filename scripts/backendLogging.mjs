// Keep child diagnostics local. Print only recognized suite counts or numeric test positions.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const cwd=fileURLToPath(new URL('./',import.meta.url));
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
function run(args){
  return spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:150000,
    stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:2*1024*1024});
}
function requirePass(ok){
  if(!ok)throw new Error('Verification incomplete');
}
function verify(){
  const prior=run(['backendConfiguration.mjs','--verify']);
  requirePass(!prior.error && prior.status===0);
  for(const line of ['PASS: stagingHost 24/24','PASS: stagingAwsPlan 14/14','PASS: stagingReadiness 13/13','PASS: backendConfiguration 32/32']){
    requirePass(prior.stdout.split(/\r?\n/).includes(line));
    console.log(line);
  }
  const flags=typeof vm.SourceTextModule==='function'?[]:['--experimental-vm-modules'];
  const result=run([...flags,'--test','--test-reporter=tap','backendLogging.cases.mjs']);
  const tap=result.stdout??'';
  const failures=[...tap.matchAll(/^not ok (\d{1,3})\b/gm)].map(match=>match[1]);
  if(failures.length)console.error('Check backend logging case numbers '+failures.join(', '));
  const count=label=>Number(tap.match(new RegExp('^# '+label+' ([0-9]+)\\r?$','m'))?.[1]);
  requirePass(!result.error && result.status===0 && !failures.length && count('tests')===20 &&
    count('pass')===20 && ['fail','skipped','cancelled','todo'].every(k=>count(k)===0));
  console.log('PASS: backendLogging 20/20');
  console.log('PASS: Step 317 offline logging and error handling checks. Simulated dependencies only.');
  console.log('Backend off | Atlas disconnected | Authorized INR 0 | RELEASE HOLD.');
}
if(import.meta.main){
  try{
    requirePass(process.argv.length===3 && process.argv[2]==='--verify');
    verify();
  }catch{
    console.error('FAIL: Step 317 offline checks. Check Node and the last completed suite. Do not commit. RELEASE HOLD.');
    process.exitCode=1;
  }
}
