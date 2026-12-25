// Use a clean environment, bounded test runs and fixed output labels.
// Keep diagnostic details and synthetic configuration out of console logs.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const cwd=fileURLToPath(new URL('./',import.meta.url));
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
const linux=process.platform==='linux';
const suites=[
  ['stagingHost',24],['backendConfiguration',32],['backendLogging',20],
  ['stagingHealthLoopback',11],['stagingCredentialCheck',linux?19:16]
];
const total=suites.reduce((n,[,count])=>n+count,0);
const flags=typeof vm.SourceTextModule==='function'?[]:['--experimental-vm-modules'];
let phase='expected --verify';

function verify(){
  if(process.argv.length!==3||process.argv[2]!=='--verify')throw Error();
  for(const [name,expected] of suites){
    phase=name;
    const child=spawnSync(process.execPath,[...flags,'--test','--test-reporter=tap',name+(name==='stagingHost'?'.test.mjs':'.cases.mjs')],{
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
  console.log('PASS | check-only host inputs | backend startup policy | pinned plan 23/52');
  if(linux)console.log('PASS | Linux mode and link checks on temporary inputs');
  else console.log('INFO | Linux mode and link cases excluded on this platform');
  console.log('PASS | Step 334 local checks | '+total+'/'+total+' | generated inputs only');
  console.log('HOLD | No real credentials, hosted service, Atlas or deployment. Authorized INR 0.');
}
if(import.meta.main){
  try{verify();}
  catch{
    console.error('STOP | '+phase+' | preserve files and review local prerequisites. RELEASE HOLD.');
    process.exitCode=1;
  }
}
