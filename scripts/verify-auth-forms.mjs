// Production bundle on a temporary loopback origin. Only synthetic inputs.
// The static router denies sign-in and refresh. Do not submit a valid reset or sign-up.
import assert from 'node:assert/strict';
import {realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {customer,openRouting} from './stagingRouting.mjs';
import {certificate,bundle} from './verify-staging-routing.mjs';
import {withBrowser,monitor} from './stagingBrowser.mjs';

let phase='temporary snapshot';
async function exercise(call, watch, port) {
  const origin='https://'+customer+':'+port;
  const login=origin+'/api/v1/auth/login';
  const evaluate=async expression=>{
    const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    assert.ok(!r.exceptionDetails);
    return r.result.value;
  };
  async function wait(condition){
    const until=Date.now()+15000;
    do {
      if(await evaluate('Boolean('+condition+')'))return;
      await delay(70);
    }while(Date.now()<until);
    throw Error('Browser state timeout');
  }
  const q=s=>'document.querySelector('+JSON.stringify(s)+')';
  const click=async selector=>evaluate(q(selector)+'.click()');
  async function visit(path,selector,fragment=''){
    await evaluate('window.__whOldForm=true');
    const url=origin+path;
    const nav=await call('Page.navigate',{url:url+fragment});
    assert.ok(!nav.errorText);
    await wait('!window.__whOldForm && document.readyState==="complete" && location.href==='+
      JSON.stringify(url)+' && '+q(selector));
    assert.equal(await evaluate('isSecureContext && !location.hash'),true);
  }
  async function fill(name,value){
    await evaluate(`(()=>{
      const el=document.querySelector('input[name="${name}"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});
      el.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
  }
  const masked=q('#password')+'?.type==="password" && '+q('#password')+'.value==="" && '+
    q('.wh-eye')+'?.getAttribute("aria-pressed")==="false"';
  const alert=q('[role=alert]')+'?.textContent.trim()';
  const submit=()=>evaluate('document.querySelector("form").requestSubmit()');
  for(const [width,height] of [[1280,900],[390,844],[320,640]]){
    phase='login '+width;
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<800});
    await visit('/login','#password:enabled');
    await wait(alert+'==="Session recovery is disabled in this preview."');
    await fill('email','visitor@example.test');
    await fill('password','fake-only');
    await click('.wh-eye');
    await wait(q('#password')+'.type==="text"');
    phase='switch to phone '+width;
    await click('.wh-mode button:last-child');
    await wait(q('#phone')+' && '+masked);
    await fill('password','local-only');
    await click('.wh-eye');
    await wait(q('#password')+'.type==="text"');
    await click('.wh-mode button:first-child');
    await wait(q('#email')+' && '+masked);
    phase='denied sign-in '+width;
    const before=watch.count(login);
    await fill('password','fake-only');
    await click('.wh-eye');
    await wait(q('#password')+'.type==="text"');
    await submit();
    await wait(alert+'==="Sign-in is disabled in this preview." && '+masked);
    assert.equal(watch.count(login),before+1);
    console.log('PASS | '+width+'px | login mode switch both ways and masked retry after denial');

    phase='registration rules '+width;
    await visit('/register','#confirmPassword');
    const rules=q('.wh-password-rules');
    await wait(rules+'?.textContent.includes("At least 15 characters")');
    const ok=q('.wh-password-rules span:first-child')+'.classList.contains("wh-good")';
    await fill('password','x'.repeat(14));await wait('!'+ok);
    await fill('password','x'.repeat(15));await wait(ok);
    await fill('confirmPassword','y'.repeat(15));await wait(q('.wh-match-bad'));
    await fill('confirmPassword','x'.repeat(15));await wait(q('.wh-match-good'));
    await fill('password','अ'.repeat(24));await wait(q('.wh-password-rules span:last-child.wh-good'));
    await fill('password','अ'.repeat(24)+'a');await wait(q('.wh-password-rules span:last-child.wh-bad'));

    phase='missing reset token '+width;
    await visit('/reset-password','.wh-reset-invalid');
    assert.equal(await evaluate('!document.querySelector("form")'),true);
    phase='forgot password '+width;
    await visit('/forgot-password','input[name=email]');
    assert.equal(await evaluate(q('input[name=email]')+'.required'),true);
    phase='reset fragment removal '+width;
    await visit('/reset-password','#newPassword','#token='+'f'.repeat(64));
    phase='reset production limits '+width;
    assert.equal(await evaluate(q('#newPassword')+'.minLength'),15);
    const minOK=q('.wh-reset-rule')+'.classList.contains("wh-reset-rule-valid")';
    await wait(q('.wh-reset-requirements')+'.textContent.includes("At least 15 characters")');
    await fill('newPassword','x'.repeat(14));await wait('!'+minOK);
    await fill('newPassword','x'.repeat(15));await wait(minOK);
    await fill('confirmPassword','y'.repeat(15));
    await submit();await wait(alert+'==="Passwords do not match."');
    const long='अ'.repeat(24)+'x';
    await fill('newPassword',long);await fill('confirmPassword',long);
    await submit();await wait(alert+'==="Password must not exceed 72 bytes."');
    assert.equal(await evaluate('!location.hash && document.cookie===""'),true);
    await delay(150);
    assert.equal(watch.count(login),before+1);
    assert.equal(watch.issues().length,0);
    console.log('PASS | '+width+'px | register, forgot and reset | no sign-up, email or reset request');
  }
}

async function run(){
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  assert.equal(basename(root),'repo');
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,'production');
  for(const key of ['WATTHOOD_ENV','MONGODB_URI','WATTHOOD_TEST_MONGO_URI','WATTHOOD_STAGING_MIGRATION'])
    assert.equal(process.env[key],undefined);
  phase='isolated TLS';
  const tls=certificate();
  const router=await openRouting({...tls,frontend:await bundle(root,'frontend'),adminFiles:await bundle(root,'admin'),offline:true});
  try{
    const watch=monitor(router.port);
    phase='isolated browser';
    await withBrowser(process.argv[2],tls.cert,watch.accept,call=>exercise(call,watch,router.port));
    assert.equal(watch.issues().length,0);
  }finally{await router.stop();}
  console.log('PASS | offline authentication forms | profile and listener closed');
}
run().catch(()=>{console.error('STOP | authentication forms | '+phase);process.exitCode=1});
