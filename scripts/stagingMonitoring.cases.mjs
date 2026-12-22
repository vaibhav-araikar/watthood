import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EventEmitter,once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {fixture,staging} from './backendConfigurationFixture.mjs';
import {budget,nominal,reply,scenarios,start} from './stagingMonitoring.mjs';
import {health,limits,monitor,resources,route} from './stagingMonitoringPolicy.mjs';

const mode='health-simulation';
const check=changes=>health(mode,{...reply(200),...changes},start);
const tick=i=>start+60000*i;
const asBody=changes=>({raw:JSON.stringify({...JSON.parse(reply(200).raw),...changes})});

test('earlier static routing code returns the offline response on both origins without HTTP',async()=>{
  let handle,calls=0;
  const server=new EventEmitter();
  server.listen=()=>queueMicrotask(()=>server.emit('listening'));
  server.address=()=>({port:443});
  server.close=done=>done();
  server.closeAllConnections=()=>{};
  const deps={
    'node:events':{once},
    'node:https':{createServer:(_,fn)=>{handle=fn;return server;}},
    'node:http':{get:()=>{calls++;throw new Error('No upstream allowed');}},
    '../shared/index.js':{isHealthResponse:()=>{throw new Error('Static mode only');}}
  };
  const context=vm.createContext({});
  const src=readFileSync(new URL('./stagingRouting.mjs',import.meta.url),'utf8');
  const mod=new vm.SourceTextModule(src,{context});
  await mod.link(id=>new vm.SyntheticModule(Object.keys(deps[id]),function(){
    for(const [key,value] of Object.entries(deps[id]))this.setExport(key,value);
  },{context}));
  await mod.evaluate();
  const api=mod.namespace;
  const handleServer=await api.openRouting({profile:'package',offline:true});
  const config=JSON.parse(readFileSync(new URL('./stagingHost.example.json',import.meta.url),'utf8'));
  const hosts=[...api.routingHosts('package')];
  assert.deepEqual(hosts,[config.customer,config.admin].map(value=>new URL(value).hostname));
  for(const servername of hosts){
    const authority=servername+':443';
    const headers={};
    let status,raw;
    await handle({method:'GET',url:route,socket:{servername,localPort:443},headers:{host:authority},
      headersDistinct:{host:[authority]}},{
      setHeader(k,v){headers[k]=v;},writeHead(code,fields){status=code;Object.assign(headers,fields);},
      end(data){raw=data;}
    });
    const sample={...reply(502),status,raw,cache:headers['Cache-Control'],mime:headers['Content-Type'],
      redirect:'Location' in headers,setCookie:'Set-Cookie' in headers,upstreamCalls:calls};
    assert.equal(health('static',sample,start).reason,'expected-offline');
  }
  assert.equal(calls,0);
  await handleServer.stop();
});
test('application health handler reports the simulated connection state in both directions',async()=>{
  const f=fixture(staging());
  await f.load('server.js');
  for(const state of [1,0,1]){
    f.connection.readyState=state;
    const response=f.request('GET',route);
    const sample={...reply(response.code),raw:JSON.stringify(response.body),cache:response['Cache-Control']};
    assert.equal(health(mode,sample,Date.now()).reason,state?'connected':'database-unavailable');
  }
});
test('static 502 needs explicit isolation evidence',()=>{
  for(const upstreamCalls of [undefined,1,2])assert.equal(
    health('static',{...reply(502),upstreamCalls},start).reason,'upstream-not-isolated');
});
test('static unexpected service or malformed 502 never counts as success',()=>{
  for(const status of [200,503,404])assert.equal(
    health('static',{...reply(status),upstreamCalls:0},start).level,'critical');
  assert.equal(health('static',{...reply(502),raw:'{}'},start).level,'warning');
});
test('a simulated proxied 502 is not diagnosed as a database disconnect',()=>{
  assert.equal(check({...reply(502),upstreamCalls:1}).reason,'upstream-unavailable');
  assert.equal(check(reply(503)).reason,'database-unavailable');
  assert.equal(check({upstreamCalls:0}).reason,'upstream-count');
});
test('only exact GET on the planned route is considered',()=>{
  for(const change of [{method:'HEAD'},{method:'POST'},{path:route+'/'},{path:route+'?test'}])
    assert.equal(check(change).reason,'wrong-probe');
});
test('untrusted TLS, cookies and redirects demand immediate review',()=>{
  for(const change of [{trustedTls:false},{redirect:true},{setCookie:true}])
    assert.equal(check(change).level,'critical');
});
test('reject cached or non JSON responses',()=>{
  assert.equal(check({cache:'public'}).reason,'response-headers');
  assert.equal(check({mime:'text/html'}).reason,'response-headers');
});
test('timeout and UTF-8 size limits are enforced',()=>{
  assert.equal(check({elapsedMs:limits.timeoutMs-1}).level,'ok');
  assert.equal(check({elapsedMs:limits.timeoutMs}).reason,'timeout');
  assert.equal(check({raw:'é'.repeat(1025)}).reason,'response-size');
});
test('strict body and status agreement',()=>{
  for(const body of [{success:false},{database:'disconnected'},{message:'other'},{extra:1}])
    assert.equal(check(asBody(body)).reason,'response-shape');
  assert.equal(check({status:503}).reason,'response-shape');
  assert.equal(check({status:500}).reason,'http-error');
});
test('malformed or duplicate fields never reach the result',()=>{
  const raw=reply(200).raw;
  for(const value of ['private-marker','null','{"success":true,'+raw.slice(1)]){
    const result=check({raw:value});
    assert.equal(result.reason,'response-shape');
    assert.deepEqual(Object.keys(result),['reason','level']);
  }
});
test('stale, malformed and future timestamps',()=>{
  for(const time of [start-90001,start+5001])assert.equal(check(reply(200,time)).reason,'invalid-time');
  for(const time of [start-90000,start+5000])assert.equal(check(reply(200,time)).level,'ok');
  assert.equal(check(asBody({timestamp:'yesterday'})).reason,'invalid-time');
});
test('host resources distinguish absent and incomplete samples from nominal',()=>{
  assert.equal(resources(null).reason,'missing');
  assert.equal(resources(nominal).level,'ok');
  for(const change of [{memoryPct:undefined},{diskPct:101},{cpuPct:NaN},{credits:-1}])
    assert.equal(resources({...nominal,...change}).reason,'incomplete-metrics');
});
test('CPU and credit warning boundaries',()=>{
  assert.equal(resources({...nominal,cpuPct:85}).reason,'cpu-pressure');
  assert.equal(resources({...nominal,credits:10}).reason,'low-credits');
});
test('memory and disk warning boundaries',()=>{
  assert.equal(resources({...nominal,memoryPct:85}).reason,'memory-pressure');
  assert.equal(resources({...nominal,diskPct:90}).reason,'disk-pressure');
  assert.equal(resources({...nominal,diskPct:89}).level,'ok');
});
test('instance failure and expired TLS are critical',()=>{
  for(const sample of [{instanceOk:false},{certificateDays:0},{certificateDays:-1}])
    assert.equal(resources(sample).level,'critical');
  assert.equal(resources({...nominal,certificateDays:14}).reason,'renew-certificate');
});
test('two warnings open once and two good samples clear once',()=>{
  const report=scenarios();
  for(const group of [report.database,report.host]){
    assert.deepEqual(group.map(x=>x.transition),['none','none','open','none','none','clear']);
    assert.deepEqual(group.map(x=>x.open),[false,false,true,true,true,false]);
  }
});
test('critical alert starts immediately and does not auto-clear on first good',()=>{
  const observe=monitor('static');
  assert.equal(observe('admin',start,reply(200)).transition,'open');
  assert.equal(observe('admin',tick(1),reply(502)).open,true);
  assert.equal(observe('admin',tick(2),reply(502)).transition,'clear');
});
test('independent streams cannot clear each other',()=>{
  const observe=monitor('static');
  observe('admin',start,reply(200));
  observe('customer',start,reply(502));
  assert.equal(observe('customer',tick(1),reply(502)).open,false);
  assert.equal(observe('admin',tick(1),reply(502)).open,true);
});
test('missed checks are explicit and trigger after two null samples',()=>{
  const observe=monitor(mode);
  assert.equal(observe('customer',start,null).open,false);
  assert.equal(observe('customer',tick(1),null).transition,'open');
});
test('a single failure between good samples does not open',()=>{
  const observe=monitor(mode);
  for(const [i,code] of [200,503,200,503].entries())
    assert.equal(observe('customer',tick(i),reply(code,tick(i))).open,false);
});
test('duplicate, early or out of order events do not advance streaks',()=>{
  const observe=monitor(mode);
  observe('host',start,null);
  for(const t of [start,start-1,tick(4)])assert.throws(()=>observe('host',t,null));
  assert.equal(observe('host',tick(5),null).transition,'open');
});
test('gaps break streaks without clearing open incidents',()=>{
  const observe=monitor(mode);
  observe('customer',start,null);
  assert.equal(observe('customer',tick(2),null).open,false);
  assert.equal(observe('customer',tick(3),null).open,true);
  for(const i of [4,6])assert.equal(observe('customer',tick(i),reply(200,tick(i))).open,true);
});
test('unsupported profile and unknown channel are refused',()=>{
  assert.throws(()=>monitor('live'));
  assert.throws(()=>monitor('static')('other',start,null));
});
test('prior budget, unknown combined cost and release hold preserved',()=>{
  assert.deepEqual(budget(),{ceiling:2500,authorized:0,release:'HOLD',total:null,aboveWithKnownAmounts:false});
  assert.equal(budget(0,0).total,null);
});
test('known extra charges can cross the ceiling even when the bill is incomplete',()=>{
  assert.equal(budget(1000,1500).aboveWithKnownAmounts,true);
  for(const value of [-1,0.5,'0',NaN])assert.throws(()=>budget(value));
});
test('static successes cannot open the service or release it',()=>{
  const r=scenarios();
  assert.deepEqual(r.offline.map(x=>x.channel),['customer','admin']);
  assert.ok(r.offline.every(x=>x.reason==='expected-offline'));
  assert.equal(r.mismatch.reason,'upstream-not-isolated');
  assert.equal(r.budget.release,'HOLD');
});
test('CLI refuses live inputs and hides supplied values',()=>{
  const tool=fileURLToPath(new URL('./stagingMonitoring.mjs',import.meta.url));
  const marker='private-test-marker';
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SYSTEMROOT|WINDIR|PATH|TEMP|TMP)$/i.test(k)));
  const r=spawnSync(process.execPath,[tool,'--url',marker],{encoding:'utf8',env,timeout:15000,windowsHide:true});
  assert.equal(r.status,1);
  assert.match(r.stderr,/FAIL: Step 319/);
  assert.ok(!(r.stdout+r.stderr).includes(marker));
});
