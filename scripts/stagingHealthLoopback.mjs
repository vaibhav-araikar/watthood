// Use a clean environment, bounded test runs and fixed output labels.
// Keep diagnostic details and synthetic configuration out of console logs.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const cwd=fileURLToPath(new URL('./',import.meta.url));
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
const suites=[['backendConfiguration',32],['backendLogging',20],['stagingHealthLoopback',11]];
const flags=typeof vm.SourceTextModule==='function'?[]:['--experimental-vm-modules'];
let phase='expected --verify';

function verify(){
  if(process.argv.length!==3||process.argv[2]!=='--verify')throw Error();
  for(const [name,expected] of suites){
    phase=name;
    const child=spawnSync(process.execPath,[...flags,'--test','--test-reporter=tap',name+'.cases.mjs'],{
      cwd,env,timeout:90000,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:2097152
    });
    const text=child.stdout??'';
    const count=label=>Number(text.match(new RegExp('^# '+label+' ([0-9]+)\\r?$','m'))?.[1]);
    const failures=[...text.matchAll(/^not ok (\d{1,3})\b/gm)].map(m=>m[1]);
    if(failures.length)console.error('REVIEW | '+name+' | case numbers '+failures.join(', '));
    if(child.error||child.status!==0||failures.length||count('tests')!==expected||
       count('pass')!==expected||['fail','cancelled','skipped','todo'].some(k=>count(k)!==0))throw Error();
    console.log('PASS | '+name+' '+expected+'/'+expected);
  }
  console.log('PASS | both local HTTPS origins | 200 -> 503 -> 200 | simulated database');
  console.log('PASS | blocked routes, credential isolation, static 502 and idle connection shutdown');
  console.log('PASS | Step 333 local health checks | 63/63 | listeners closed');
  console.log('HOLD | No live app, Atlas, hosted access or deployment. Authorized INR 0.');
}
if(import.meta.main){
  try{verify();}
  catch{
    console.error('STOP | '+phase+' | preserve files and review local prerequisites. RELEASE HOLD.');
    process.exitCode=1;
  }
}
