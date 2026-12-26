import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {checkUnit,exercise} from './stagingService.mjs';

const cwd=fileURLToPath(new URL('./',import.meta.url));
const linux=process.platform==='linux';
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|LANG|SYSTEMDRIVE)$/i.test(k)));
const raw=readFileSync(new URL('./watthood-stage-rehearsal.service',import.meta.url));
const unit=raw.toString('utf8').replaceAll('\r\n','\n');
const cli=(args,extra={})=>spawnSync(process.execPath,args,{cwd,encoding:'utf8',windowsHide:true,
  timeout:80000,env:{...env,...extra},maxBuffer:65536,stdio:['ignore','pipe','pipe']});

test('the unit is a private one-shot with one fixed entry and zero credential inputs',()=>{
  checkUnit(raw);
  checkUnit(Buffer.from(unit.replaceAll('\n','\r\n')));
  const lines=unit.split('\n');
  assert.deepEqual(lines.filter(l=>l.startsWith('Exec')),[
    'ExecStart=/usr/bin/node /opt/watthood/rehearsal/scripts/stagingService.mjs --rehearse'
  ]);
  for(const line of ['Type=oneshot','DynamicUser=yes','PrivateNetwork=yes','ProtectSystem=strict',
    'RestrictAddressFamilies=AF_UNIX AF_INET','IPAddressDeny=any','IPAddressAllow=127.0.0.1/32',
    'Restart=no','TimeoutStartSec=90s','TimeoutStopSec=10s','NoNewPrivileges=yes','KillMode=control-group'])
    assert.ok(lines.includes(line));
  assert.doesNotMatch(unit,/^\[Install\]|^(?:Environment|LoadCredential|PassEnvironment|SetCredential)|server\.js/m);
});

test('replaced commands, private-network changes and extra directives are rejected',()=>{
  for(const changed of [unit.replace('--rehearse','--verify'),unit.replace('DynamicUser=yes','User=root'),
    unit.replace('PrivateNetwork=yes','PrivateNetwork=no'),unit.replace('Restart=no','Restart=always'),
    unit+'EnvironmentFile=/example\n',unit+'[Install]\nWantedBy=multi-user.target\n'])
    assert.throws(()=>checkUnit(Buffer.from(changed)));
});

test('a direct command line cannot start the internal child',()=>{
  const r=cli(['--experimental-vm-modules','stagingServiceChild.mjs','healthy']);
  assert.ok(!r.error && r.status===70 && !r.stdout);
});

test('refuse inherited application settings, extra arguments and unsupported modes',async()=>{
  for(const [args,extra] of [
    [['--rehearse'],{MONGODB_URI:'fixture-do-not-print'}],
    [['--rehearse'],{CREDENTIALS_DIRECTORY:'fixture-do-not-print'}],
    [['--rehearse','extra'],{}],[['--start'],{}]
  ]){
    const r=cli(['stagingService.mjs',...args],extra);
    assert.ok(!r.error && r.status===1 && !r.stdout && !r.stderr.includes('fixture-do-not-print'));
  }
  await assert.rejects(exercise('real'));
  await assert.rejects(exercise('healthy','SIGKILL'));
});

test('the service command verifies a refusal and two bounded lifecycles',()=>{
  const r=cli(['stagingService.mjs','--rehearse']);
  assert.ok(!r.error && r.status===0 && !r.stderr);
  assert.equal(r.stdout.trim(),'PASS | isolated startup, closed routes and shutdown | '+(linux?'os':'ipc')+' | RELEASE HOLD');
});

for(const fault of ['connect','primary','schema','index','lost','bind']){
  test('child reports a nonzero startup refusal for '+fault,async()=>{
    assert.equal(await exercise(fault),'refused');
  });
}

for(const signal of ['SIGTERM','SIGINT']){
  test('IPC control reaches the '+signal+' handler and closes an accepted idle socket',async()=>{
    assert.equal(await exercise('healthy',signal,'ipc'),'stopped');
  });
}

test('failed synthetic disconnect closes the socket and returns failure once',async()=>{
  assert.equal(await exercise('disconnect','SIGTERM','ipc'),'cleanup-failed');
});

if(linux){
  for(const signal of ['SIGTERM','SIGINT']){
    test('Linux sends real '+signal+' to the isolated child and observes a normal exit',async()=>{
      assert.equal(await exercise('healthy',signal,'os'),'stopped');
    });
  }
}
