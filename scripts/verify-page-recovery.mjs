// Test only against the temporary, built preview. No authenticated actions.
import assert from 'node:assert/strict';
import {realpath} from 'node:fs/promises';
import {basename,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {admin,customer,openRouting} from './stagingRouting.mjs';
import {bundle,certificate,client,check} from './verify-staging-routing.mjs';
import {monitor,withBrowser} from './stagingBrowser.mjs';

let phase='temporary checkout';
async function exercise(call,port,watch) {
  async function evaluate(expression){
    const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    assert.ok(!r.exceptionDetails);
    return r.result.value;
  }
  async function waitFor(condition){
    const end=Date.now()+18000;
    do{
      if(await evaluate('Boolean('+condition+')'))return;
      await delay(80);
    }while(Date.now()<end);
    throw Error('browser timeout');
  }
  const popup='document.querySelector("#wh-page-recovery")';
  const email='document.querySelector("input[type=email]")';
  const trigger=(message)=>evaluate(`(()=>{
    const event=new Event("vite:preloadError",{cancelable:true});
    event.payload=new TypeError(${JSON.stringify(message)});
    return window.dispatchEvent(event);
  })()`);
  async function click(index){
    const [x,y]=await evaluate(`(()=>{
      const rect=${popup}.querySelectorAll('button')[${index}].getBoundingClientRect();
      return [rect.left+rect.width/2,rect.top+rect.height/2];
    })()`);
    for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
  }
  for(const width of [1280,390]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:900,deviceScaleFactor:1,mobile:width===390});
    for(const [host,role] of [[customer,'customer'],[admin,'admin']]){
      const name=role+' '+width+'px';
      const origin='https://'+host+':'+port;
      const url=origin+(host===admin?'/':'/login');
      const ready='document.readyState==="complete" && location.href==='+JSON.stringify(url)+' && isSecureContext && document.querySelector("input[type=password]:enabled") && '+
        (host===admin?'document.querySelector("input[autocomplete=one-time-code]")':'document.querySelector("[role=alert]")?.innerText==="Session recovery is disabled in this preview."');
      phase=name+' sign-in screen';
      await evaluate('window.__wh329Previous=true');
      assert.ok(!(await call('Page.navigate',{url})).errorText);
      await waitFor('!window.__wh329Previous && '+ready);
      await evaluate('document.fonts.ready.then(()=>true)');
      assert.ok(await evaluate('!'+popup));
      phase=name+' unrelated failure ignored';
      const before=watch.count('https://'+customer+':'+port+'/api/v1/auth/refresh');
      await evaluate(`window.__wh329Draft=true; ${email}.value="preview@example.test"; true`);
      assert.ok(await trigger('Failed to fetch dynamically imported module: https://other.example.test/assets/other-12345678.js'));
      assert.ok(await evaluate('!'+popup));
      phase=name+' duplicate events, warning and focus';
      const problem='Failed to fetch dynamically imported module: '+origin+'/assets/expired-0123dead.js';
      assert.ok(await trigger(problem));
      assert.ok(await trigger(problem));
      await waitFor(popup+'?.open');
      await delay(160);
      assert.ok(await evaluate(`(()=>{
        const d=${popup}, b=d.querySelectorAll('button'), r=d.getBoundingClientRect();
        return document.querySelectorAll('#wh-page-recovery').length===1 && b.length===2 &&
          b[0]===document.activeElement && b[0].innerText==='Stay here' && b[1].innerText==='Reload page' &&
          d.innerText.includes('unsaved changes') && !d.innerText.includes('expired-') &&
          r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
          Array.from(b).every(el=>el.getBoundingClientRect().height>=44);
      })()`));
      phase=name+' stay and Escape without reload';
      await click(0);
      await waitFor('!'+popup);
      assert.ok(await trigger('Unable to preload CSS for /assets/page-0123dead.css'));
      await waitFor(popup+'?.open');
      for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
      await waitFor('!'+popup);
      assert.ok(await evaluate('window.__wh329Draft===true && '+email+'.value==="preview@example.test"'));
      assert.equal(watch.count('https://'+customer+':'+port+'/api/v1/auth/refresh'),before);
      phase=name+' explicit reload only';
      assert.ok(await trigger(problem));
      await waitFor(popup+'?.open');
      assert.ok(await evaluate(`(${popup}.querySelectorAll("button")[1].click(),${popup}.open===true)`));
      await click(1);
      await waitFor('!window.__wh329Draft && performance.getEntriesByType("navigation")[0]?.type==="reload" && '+ready);
      await delay(250);
      assert.ok(await evaluate('!'+popup+' && !document.cookie && !document.querySelector(".admin-shell,.wh-charge-actions")'));
      assert.equal(watch.count('https://'+customer+':'+port+'/api/v1/auth/refresh'),before+(host===customer?1:0));
      assert.deepEqual(watch.issues(),[]);
      console.log('PASS | '+name+' | one notice, Stay here, Escape and manual reload');
    }
  }
}
async function run(){
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  assert.equal(process.argv.length,3);
  assert.equal(basename(root),'repo');
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,'production');
  phase='local routing';
  const tls=certificate();
  const router=await openRouting({...tls,offline:true,frontend:await bundle(root,'frontend'),adminFiles:await bundle(root,'admin')});
  const watch=monitor(router.port);
  try{
    const get=client(router.port,tls.cert);
    for(const host of [customer,admin]){
      check(await get(host,'/api/v1/health'),502,'application/json');
      check(await get(host,'/assets/expired-0123dead.js'),404,'application/json');
    }
    phase='headless browser startup';
    await withBrowser(process.argv[2],tls.cert,watch.accept,call=>exercise(call,router.port,watch));
    assert.deepEqual(watch.issues(),[]);
  }finally{await router.stop()}
  console.log('PASS | injected preload events checked | profile removed and listener closed');
}
run().catch(()=>{console.error('STOP | page recovery | '+phase);process.exitCode=1});
