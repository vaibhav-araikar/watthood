// Synthetic inputs only. Do not look at the operator's credential directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,copyFileSync,linkSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,
  rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {verifyHostCredentials} from './stagingHost.mjs';
import {host,hostText,staging} from './backendConfigurationFixture.mjs';

const checker=fileURLToPath(new URL('./stagingHost.mjs',import.meta.url));
const plan=new URL('../backend/src/config/stagingIndexPlan.json',import.meta.url);
const policy=new URL('../backend/src/config/stagingPolicy.js',import.meta.url);
const pass='PASS: offline host inputs and pinned plan 23/52. RELEASE HOLD.';
const fail='FAIL: offline host check rejected. RELEASE HOLD.';
const report={release:'HOLD',checkOnly:true,collections:23,indexes:52};
const rejected=dir=>assert.rejects(verifyHostCredentials(dir),
  e=>e.message==='Private staging check rejected' && e.cause===undefined);
const common=Object.fromEntries(Object.entries(process.env).filter(([k])=>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|SYSTEMDRIVE)$/i.test(k)));

function inputs(t) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'WattHood-334-test-')));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const dir=join(root,'inputs');
  mkdirSync(dir,{mode:0o700});
  const path=name=>join(dir,name);
  const put=(name,data)=>writeFileSync(path(name),data,{mode:0o600});
  const sample=staging();
  for (const name of host.runtimeReferences) put(name,sample[name]);
  put('host.json',hostText);
  function cli(ok,extra={},entry=checker,args=[]) {
    const result=spawnSync(process.execPath,[entry,...args],{
      cwd:root,env:{...common,NODE_ENV:'production',CREDENTIALS_DIRECTORY:dir,...extra},
      encoding:'utf8',timeout:15000,maxBuffer:65536,windowsHide:true
    });
    assert.ok(!result.error && result.status===(ok?0:1));
    // Do not copy arbitrary child output into a failure diagnostic.
    assert.ok(result.stdout.trim()===(ok?pass:'') && result.stderr.trim()===(ok?'':fail));
  }
  function kit(){
    const control=join(root,'scripts','stagingHost.mjs');
    const cfg=join(root,'backend','src','config');
    mkdirSync(join(root,'scripts'));
    mkdirSync(cfg,{recursive:true});
    copyFileSync(checker,control);
    copyFileSync(plan,join(cfg,'stagingIndexPlan.json'));
    copyFileSync(policy,join(cfg,'stagingPolicy.js'));
    writeFileSync(join(root,'backend','package.json'),'{"type":"module"}');
    return {control,cfg};
  }
  return {root,dir,put,path,sample,cli,kit};
}

test('real startup policy accepts the fixed example and returns counts only',async t=>{
  const {dir}=inputs(t);
  const keys=['NODE_ENV','CREDENTIALS_DIRECTORY','WATTHOOD_ENV','PORT',...host.runtimeReferences];
  const before=keys.map(key=>process.env[key]);
  const result=await verifyHostCredentials(dir);
  assert.ok(Object.isFrozen(result));
  assert.deepEqual(result,report);
  assert.ok(keys.every((key,i)=>before[i]===process.env[key]));
});

test('the check-only CLI accepts one LF or CRLF and emits only the fixed status',t=>{
  const {sample,put,cli}=inputs(t);
  for (const [i,key] of host.runtimeReferences.entries()) put(key,sample[key]+(i%2?'\n':'\r\n'));
  cli(true);
});

test('every declared file is mandatory',async t=>{
  const {dir,path,put}=inputs(t);
  for (const key of ['host.json',...host.runtimeReferences]){
    const original=readFileSync(path(key));
    unlinkSync(path(key));
    await rejected(dir);
    put(key,original);
  }
});

test('extra files and unknown inputs block the check',async t=>{
  const {dir,put}=inputs(t);
  put('unexpected.txt','unused');
  await rejected(dir);
});

test('missing, relative and file paths are rejected',async t=>{
  const {root,path}=inputs(t);
  for (const bad of [undefined,'relative',join(root,'missing'),path('host.json')]) await rejected(bad);
});

test('a directory cannot substitute for one input',async t=>{
  const {dir,path}=inputs(t);
  unlinkSync(path('MONGODB_URI'));
  mkdirSync(path('MONGODB_URI'));
  await rejected(dir);
});

test('empty or oversized files fail before policy evaluation',async t=>{
  const {dir,put}=inputs(t);
  for (const bytes of [Buffer.alloc(0),Buffer.alloc(8193,32)]) {
    put('host.json',bytes);
    await rejected(dir);
  }
});

test('reject malformed UTF-8, BOMs, extra lines and embedded control bytes',async t=>{
  const {dir,put,sample}=inputs(t);
  const key='JWT_ACCESS_SECRET';
  for (const value of [Buffer.from([0xc3,0x28]),'\uFEFF'+sample[key],sample[key]+'\n\n',sample[key]+'\0']){
    put(key,value);
    await rejected(dir);
  }
  put(key,sample[key]);
  put('host.json','\uFEFF'+hostText);
  await rejected(dir);
});

test('one staging target, no URI options and no reused secrets',async t=>{
  const {dir,put,sample}=inputs(t);
  put('MONGODB_URI',sample.MONGODB_URI+'?retryWrites=true');
  await rejected(dir);
  put('MONGODB_URI',sample.MONGODB_URI);
  put('STAGING_MONGODB_HOST','other.stage.mongodb.net');
  await rejected(dir);
  put('STAGING_MONGODB_HOST',sample.STAGING_MONGODB_HOST);
  put('OTP_HASH_SECRET',sample.JWT_ACCESS_SECRET.toUpperCase());
  await rejected(dir);
});

test('the file boundary enforces the host example and rejects duplicate keys',async t=>{
  const {dir,put}=inputs(t);
  for (const raw of [hostText.replace('{','{"publish":false,'),JSON.stringify({...host,publish:true}),
    JSON.stringify({...host,backend:{...host.backend,address:'0.0.0.0'}})]){
    put('host.json',raw);
    await rejected(dir);
  }
});

test('CLI rejects environment overrides before checking the files',t=>{
  const {cli}=inputs(t);
  for (const extra of [{NODE_ENV:'development'},{EMAIL_DELIVERY_MODE:'active'},
    {RESEND_API_KEY:'fixture'},{GMAIL_USER:'fixture'},{EMAIL_TEST_TO:'fixture'},
    {BOOKING_API_TEST_ENABLED:'true'},{PORT:'5001'}]) cli(false,extra);
});

test('the CLI fails with one fixed line for a missing input or an extra argument',t=>{
  const {cli,path}=inputs(t);
  cli(false,{},checker,['extra']);
  unlinkSync(path('STAGING_MONGODB_HOST'));
  cli(false);
});

test('a separate checker copy needs the packaged policy and the original plan',t=>{
  const {kit,cli}=inputs(t);
  const {control,cfg}=kit();
  cli(true,{},control);
  unlinkSync(join(cfg,'stagingPolicy.js'));
  cli(false,{},control);
  copyFileSync(policy,join(cfg,'stagingPolicy.js'));
  writeFileSync(join(cfg,'stagingIndexPlan.json'),'{}');
  cli(false,{},control);
});

test('the CLI actually consults the policy and masks a policy exception',t=>{
  const {kit,cli}=inputs(t);
  const {control,cfg}=kit();
  const stub=join(cfg,'stagingPolicy.js');
  writeFileSync(stub,'export function startupPolicy(){return {mode:"development"}}');
  cli(false,{},control);
  writeFileSync(stub,'export function startupPolicy(env){throw Error(env.MONGODB_URI)}');
  cli(false,{},control);
});

test('only the expected ten fields are supplied to the policy',t=>{
  const {kit,cli}=inputs(t);
  const {control,cfg}=kit();
  const keys=['NODE_ENV','WATTHOOD_ENV','PORT','CORS_ORIGINS','ADMIN_ORIGIN',
    'MONGODB_DB_NAME',...host.runtimeReferences].sort();
  const source=[
    'export function startupPolicy(input){',
    'if (Object.keys(input).sort().join(",")!=='+JSON.stringify(keys.join(','))+') throw Error();',
    'if (process.env.MONGODB_URI || input.NODE_ENV!=="production" || input.WATTHOOD_ENV!=="staging") throw Error();',
    'return {mode:"staging",port:Number(input.PORT),dbName:input.MONGODB_DB_NAME};}'
  ].join('\n');
  writeFileSync(join(cfg,'stagingPolicy.js'),source);
  cli(true,{UNRELATED_SETTING:'fixture'},control);
});

test('the service maps only the five expected sources and runs the offline check once',()=>{
  const text=readFileSync(new URL('./watthood-stage-check.service',import.meta.url),'utf8');
  const directives=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s && !s.startsWith('#'));
  assert.deepEqual(directives.filter(l=>l.startsWith('LoadCredential')),[
    'LoadCredential=host.json:/etc/watthood/staging/host.json',
    ...host.runtimeReferences.map(k=>'LoadCredential='+k+':/etc/watthood/staging/credentials/'+k)
  ]);
  assert.deepEqual(directives.filter(l=>l.startsWith('Exec')),[
    'ExecStart=/usr/bin/node /opt/watthood/staging/scripts/stagingHost.mjs'
  ]);
  for (const line of ['Type=oneshot','DynamicUser=yes','UMask=0077','LimitCORE=0',
    'NoNewPrivileges=yes','PrivateNetwork=yes','RestrictAddressFamilies=AF_UNIX'])
    assert.ok(directives.includes(line));
  assert.ok(!directives.some(line=>/^(?:Environment|PassEnvironment|Restart=|\[Install\])/.test(line)));
});

if (process.platform==='linux'){
  test('Linux directory and file permissions are private',async t=>{
    const {dir,path}=inputs(t);
    const key=path('MONGODB_URI');
    chmodSync(dir,0o755);
    await rejected(dir);
    chmodSync(dir,0o700);
    for (const mode of [0o644,0o700]){
      chmodSync(key,mode);
      await rejected(dir);
    }
    chmodSync(key,0o400);
    chmodSync(dir,0o500);
    try { assert.deepEqual(await verifyHostCredentials(dir),report); }
    finally { chmodSync(dir,0o700); }
  });
  test('Linux rejects a second hard link to a file',async t=>{
    const {root,dir,path}=inputs(t);
    linkSync(path('host.json'),join(root,'copy'));
    await rejected(dir);
  });
  test('Linux rejects a symbolic link to the directory or a credential',async t=>{
    const {root,dir,path,sample}=inputs(t);
    const alias=join(root,'alias');
    symlinkSync(dir,alias);
    await rejected(alias);
    const file=join(root,'unrelated');
    writeFileSync(file,sample.OTP_HASH_SECRET,{mode:0o600});
    unlinkSync(path('OTP_HASH_SECRET'));
    symlinkSync(file,path('OTP_HASH_SECRET'));
    await rejected(dir);
  });
}
