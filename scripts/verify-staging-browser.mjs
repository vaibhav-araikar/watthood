import assert from 'node:assert/strict';
import {realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {customer,admin,openRouting} from './stagingRouting.mjs';
import {certificate,bundle} from './verify-staging-routing.mjs';
import {withBrowser,monitor,stale} from './stagingBrowser.mjs';

let phase='snapshot';
async function exercise(call,watch,port) {
  const web='https://'+customer+':'+port;
  const ops='https://'+admin+':'+port;
  const refresh=web+'/api/v1/auth/refresh';
  const recovery='Session recovery is disabled in this preview.';
  const denied='Sign-in is disabled in this preview.';
  async function evaluate(expression) {
    const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    assert.ok(!result.exceptionDetails);
    return result.result.value;
  }
  async function waitFor(condition) {
    const limit=Date.now()+20000;
    do {
      if (await evaluate('Boolean('+condition+')')) return;
      await delay(75);
    } while (Date.now()<limit);
    throw new Error('Page timeout');
  }
  async function visit(url,selector,reload=false) {
    // Wait for a new document, even when reloading the same URL.
    await evaluate('window.__previousDocument = true');
    if (reload) await call('Page.reload',{ignoreCache:false});
    else assert.ok(!(await call('Page.navigate',{url})).errorText);
    await waitFor('!window.__previousDocument && location.href==='+JSON.stringify(url)+
      ' && document.readyState==="complete" && document.querySelector('+JSON.stringify(selector)+')');
    assert.equal(await evaluate('isSecureContext && location.protocol==="https:"'),true);
  }
  async function layout(width) {
    await evaluate('document.fonts.ready.then(()=>true)');
    const pagePhase=phase;
    phase=pagePhase+' - computed family and font loading';
    const local=await evaluate(`(async()=>{
      const primary=getComputedStyle(document.body).fontFamily.split(',')[0].replace(/["']/g,'').trim();
      if(primary!=='Plus Jakarta Sans') return false;
      for(const weight of [400,500,600,700,800]){
        const faces=await document.fonts.load(weight+' 16px "Plus Jakarta Sans"','WattHood');
        if(!faces.length || faces.some(face=>face.status!=='loaded'))return false;
      }
      return true;
    })()`);
    assert.equal(local,true,'Local Plus Jakarta Sans required');
    phase=pagePhase+' - layout';
    await delay(300);
    const ok=await evaluate(`innerWidth===${width} && document.documentElement.scrollWidth<=document.documentElement.clientWidth+1 &&
      [...document.querySelectorAll('form input,form select,form button,button.wh-route-retry')].every(el=>{
        const box=el.getBoundingClientRect();
        return box.width>0 && box.height>0 && box.left>=-1 && box.right<=innerWidth+1;
      })`);
    assert.equal(ok,true);
  }
  async function login(isAdmin,width) {
    const url=isAdmin?ops+'/':web+'/login';
    const endpoint=isAdmin?ops+'/api/v1/admin/auth/login':web+'/api/v1/auth/login';
    phase=(isAdmin?'admin':'customer')+' login page at '+width;
    await visit(url,'input[type=password]:enabled');
    const heading=isAdmin?'Administrator sign in':'Welcome back';
    await waitFor('document.body.innerText.includes('+JSON.stringify(heading)+')');
    if (!isAdmin) await waitFor('document.querySelector("[role=alert]")?.innerText==='+JSON.stringify(recovery));
    await layout(width);
    phase=(isAdmin?'admin':'customer')+' denied sign-in at '+width;
    const before=watch.count(endpoint);
    await evaluate(`(()=>{
      const fill=(selector,value)=>{
        const el=document.querySelector(selector);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
        el.dispatchEvent(new Event('input',{bubbles:true}));
      };
      fill('input[type=email]','browser@example.test');
      fill('input[type=password]','PreviewOnly!309');
      if (${isAdmin}) fill('input[autocomplete=one-time-code]','123456');
      return true;
    })()`);
    await evaluate('document.querySelector("form").requestSubmit()');
    await waitFor('document.querySelector("[role=alert]")?.innerText==='+JSON.stringify(denied)+
      ' && document.querySelector("input[type=password]:enabled")?.value===""');
    assert.equal(watch.count(endpoint),before+1);
    if (isAdmin) assert.equal(await evaluate('document.querySelector("input[autocomplete=one-time-code]").value'),'');
    assert.equal(await evaluate('location.href'),url);
    assert.equal(await evaluate('document.cookie==="" && !document.querySelector(".admin-shell,.wh-charge-actions")'),true);
    await layout(width);
  }
  for (const width of [1280,390]) {
    phase='viewport '+width;
    await call('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:900,deviceScaleFactor:1,mobile:width===390});
    await login(false,width);
    phase='registration navigation at '+width;
    await evaluate('document.querySelector("a[href=\\"/register\\"]").click()');
    await waitFor('location.pathname==="/register" && document.querySelector("input[name=confirmPassword]")');
    await layout(width);
    await visit(web+'/register','input[name=confirmPassword]',true);
    await layout(width);
    console.log('PASS: Customer login denial, cleared password and registration navigation and reload at '+width+'px.');
    for (const role of ['driver','host']) {
      const url=web+(role==='host'?'/host':'')+'/bookings/0123456789abcdef01234567/charging';
      phase=role+' protected link at '+width;
      for (const reload of [false,true]) {
        const before=watch.count(refresh);
        await visit(url,'button.wh-route-retry',reload);
        assert.equal(watch.count(refresh),before+1);
        assert.equal(await evaluate('document.querySelector("[role=alert]")?.innerText'),recovery);
        assert.equal(await evaluate('!document.querySelector(".wh-charge-actions,.wh-charge-hero,form")'),true);
        await layout(width);
      }
    }
    phase='retry while session recovery is disabled';
    const before=watch.count(refresh);
    await evaluate('document.querySelector("button.wh-route-retry").click()');
    await waitFor('document.querySelector("button.wh-route-retry:enabled") && document.querySelector("[role=alert]")');
    await delay(150);
    assert.equal(watch.count(refresh),before+1);
    assert.equal(await evaluate('document.querySelector("[role=alert]")?.innerText'),recovery);
    console.log('PASS: Driver and host deep links, refresh and retry remain closed at '+width+'px.');
    phase='missing script response';
    const result=await evaluate('fetch('+JSON.stringify(stale)+',{cache:"no-store"}).then(async r=>[r.status,r.headers.get("cache-control"),(await r.json()).success])');
    assert.deepEqual(result,[404,'no-store',false]);
    await login(true,width);
    phase='admin reload at '+width;
    await visit(ops+'/','input[autocomplete=one-time-code]',true);
    assert.equal(await evaluate('document.querySelector("input[autocomplete=one-time-code]").value'), '');
    await layout(width);
    console.log('PASS: Missing chunk returned JSON, admin login denied and admin reload verified at '+width+'px.');
  }
  phase='console and network review';
  await delay(200);
  phase='checking both local font responses';
  assert.equal(watch.fonts(),2,'Expected both origins to serve the local Latin font');
  console.log('PASS: Local Plus Jakarta Sans loaded on both origins at weights 400 to 800.');
  if (watch.issues().length) throw new Error('Unexpected browser activity');
  console.log('PASS: No unexpected browser errors, API actions or external requests.');
}

async function run() {
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  assert.equal(basename(root),'repo');
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,'production');
  for (const key of ['WATTHOOD_ENV','MONGODB_URI','WATTHOOD_TEST_MONGO_URI','WATTHOOD_STAGING_MIGRATION']) {
    assert.equal(process.env[key],undefined);
  }
  phase='isolated HTTPS setup';
  const tls=certificate();
  // This browser test needs no upstream. A health probe receives a generic 502.
  const router=await openRouting({...tls,frontend:await bundle(root,'frontend'),adminFiles:await bundle(root,'admin'),offline:true});
  const watch=monitor(router.port);
  try {
    phase='Chrome or Edge launch';
    await withBrowser(process.argv[2],tls.cert,watch.accept,call=>exercise(call,watch,router.port));
  } catch (error) {
    if (watch.issues().length) console.error('Browser findings: '+watch.issues().join(', '));
    throw error;
  } finally { await router.stop(); }
  console.log('PASS: Isolated browser closed, temporary profile removed and HTTPS listener stopped.');
}

run().catch(error=>{
  console.error('FAIL: Browser verification at '+phase+' ('+error.name+').');
  process.exitCode=1;
});
