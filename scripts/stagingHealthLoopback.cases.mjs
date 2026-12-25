// Loopback only. Run via stagingHealthLoopback.mjs --verify.
// The HTTP listener, health callback and HTTPS proxy use repository code.
// Database, Express dispatch, services, worker and process state are test doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createConnection} from 'node:net';
import {fixture,staging,host} from './backendConfigurationFixture.mjs';
import {openRouting,routingHosts,validHealth} from './stagingRouting.mjs';
import {certificate,client,check} from './verify-staging-routing.mjs';
import {health,route} from './stagingMonitoringPolicy.mjs';

const loopback='127.0.0.1';
const hosts=routingHosts('package');
const missing={success:false,message:'Not found'};
const forbidden=[
  ['POST',route],['HEAD',route],['GET',route+'?status=1'],['GET',route+'/'],
  ['GET','/api/v1/bookings'],['POST','/api/v1/auth/login'],
  ['POST','/api/v1/admin/auth/login'],['GET','/api/v1/admin/operations']
];
const dispatches=f=>f.events.filter(e=>e==='dispatch').length;
const disconnects=f=>f.events.filter(e=>e==='disconnect').length;

function localRequest(port,path,method='GET'){
  return new Promise((resolve,reject)=>{
    const req=request({hostname:loopback,port,path,method,agent:false,signal:AbortSignal.timeout(5000)},res=>{
      const parts=[];
      res.on('error',reject);
      res.on('data',chunk=>parts.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}));
    });
    req.on('error',reject);
    req.end();
  });
}

async function setup(t,fault=''){
  const settings=staging();
  let server,listener;
  const received=[];
  function transport(handle){
    assert.equal(server,undefined);
    server=createServer((req,res)=>{
      // Record only request metadata. Never print or store header values.
      received.push({address:req.socket.localAddress,method:req.method,path:req.url,
        headers:Object.keys(req.headers)});
      // Minimal response API used by the unmodified app.js health handler.
      res.status=code=>{res.statusCode=code;return res;};
      res.json=body=>{
        res.setHeader('Content-Type','application/json; charset=utf-8');
        res.end(JSON.stringify(body));
      };
      handle(req,res);
    });
    const listen=server.listen.bind(server);
    server.listen=(port,address)=>{
      assert.equal(address,loopback);
      assert.equal(port,0);
      return listen(port,address);
    };
    return server;
  }
  const f=fixture(settings,fault,{},transport);
  t.after(async()=>{
    try{
      if(listener)await listener.stop();
    }finally{
      if(server?.listening)await new Promise(resolve=>{
        server.close(resolve);
        server.closeAllConnections();
      });
    }
    assert.ok(!server?.listening);
    assert.ok(!f.events.some(e=>/^(app\.listen|init|createIndexes|worker|scheduler|dotenv)/.test(e)));
  });
  const {default:app}=await f.load('app.js');
  const {connectHealthDatabase,listenWhenReady}=await f.load('config/stagingHealth.js');
  assert.equal(f.settings.healthPath,route);
  assert.equal(host.backend.path,route);
  return {f,received,server:()=>server,async start(){
    // Never invoke the normal app entry, load dotenv, or bind port 5000.
    // The fixture supplies a synthetic catalog and a disconnected mock driver.
    await connectHealthDatabase(settings.MONGODB_URI,host.database.name,true);
    listener=await listenWhenReady(app,0,host.database.name);
    return listener;
  }};
}

async function proxy(t,port){
  const tls=certificate('package');
  const router=await openRouting({...tls,frontend:new Map(),adminFiles:new Map(),profile:'package',
    ...(port===undefined?{offline:true}:{port})});
  t.after(()=>router.stop());
  const get=client(router.port,tls.cert);
  return {get,port:router.port};
}

function monitor(reply,mode,calls,elapsedMs){
  const h=reply.headers;
  return health(mode,{method:'GET',path:route,trustedTls:true,upstreamCalls:calls,
    elapsedMs,redirect:h.location!==undefined,setCookie:h['set-cookie']!==undefined,
    cache:h['cache-control'],mime:h['content-type'],status:reply.status,raw:reply.body.toString()},Date.now());
}

test('the existing default fixture stays entirely in memory',async()=>{
  const f=fixture(staging());
  await f.load('server.js');
  assert.ok(f.events.includes('bind 127.0.0.1 5000'));
  assert.equal(f.request('GET',route).code,200);
  f.proc.emit('SIGTERM');
});

for(const [fault,expected] of [
  ['primary',/Health database check failed/],['schema',/Staging readiness or listener failed/],
  ['index',/Staging readiness incomplete/],['lost',/Staging readiness or listener failed/]
]){
  test('pre-listen gate rejects '+fault+' before creating a socket',async t=>{
    const h=await setup(t,fault);
    await assert.rejects(h.start(),expected);
    assert.equal(h.server(),undefined);
    assert.equal(disconnects(h.f),1);
    assert.equal(h.f.connection.readyState,0);
    assert.equal(h.received.length,0);
  });
}

test('exact direct GET uses the real listener and app health callback',async t=>{
  const h=await setup(t);
  const {port}=await h.start();
  const addr=h.server().address();
  assert.equal(addr.address,loopback);
  assert.equal(addr.port,port);
  assert.ok(port>0);
  assert.equal(h.f.events.filter(e=>e.startsWith('read ')).length,23);
  assert.equal(h.f.calls.length,1);
  assert.equal(h.f.calls[0].options.tls,true);
  assert.equal(h.f.calls[0].options.autoIndex,false);
  assert.equal(h.f.calls[0].options.autoCreate,false);
  for(const state of [1,0,2,3,1]){
    h.f.connection.readyState=state;
    const reply=await localRequest(port,route);
    assert.equal(reply.status,state===1?200:503);
    assert.equal(reply.headers['cache-control'],'no-store');
    assert.ok(validHealth(reply.status,JSON.parse(reply.body)));
  }
  assert.equal(dispatches(h.f),5);
  assert.equal(h.received.length,5);
});

test('other direct routes and methods never dispatch into the app',async t=>{
  const h=await setup(t);
  const {port}=await h.start();
  for(const [method,path] of forbidden){
    const r=await localRequest(port,path,method);
    assert.equal(r.status,404);
    assert.equal(r.headers['cache-control'],'no-store');
    if(method==='HEAD')assert.equal(r.body.length,0);
    else assert.deepEqual(JSON.parse(r.body),missing);
  }
  assert.equal(dispatches(h.f),0);
});

test('both HTTPS origins observe loss and recovery without forwarding client credentials',async t=>{
  const h=await setup(t);
  const {port}=await h.start();
  const r=await proxy(t,port);
  for(const state of [1,0,1]){
    h.f.connection.readyState=state;
    for(const site of hosts){
      const n=h.received.length;
      const then=performance.now();
      const reply=await r.get(site,route,{headers:{Cookie:'demo=synthetic',Authorization:'Bearer synthetic',
        Origin:'https://'+site+':'+r.port,'X-WattHood-Probe':'synthetic'}});
      check(reply,state?200:503,'application/json');
      const calls=h.received.length-n;
      assert.equal(calls,1);
      const request=h.received[n];
      assert.equal(request.address,loopback);
      assert.equal(request.method,'GET');
      assert.equal(request.path,route);
      for(const name of ['cookie','authorization','origin','x-watthood-probe'])assert.ok(!request.headers.includes(name));
      const observation=monitor(reply,'health-simulation',calls,Math.ceil(performance.now()-then));
      assert.equal(observation.reason,state?'connected':'database-unavailable');
    }
  }
  assert.equal(dispatches(h.f),6);
});

test('unrelated routes, sign-in and origin mismatches stop at HTTPS',async t=>{
  const h=await setup(t);
  const {port}=await h.start();
  const r=await proxy(t,port);
  for(const [i,site] of hosts.entries()){
    const other=hosts[1-i]+':'+r.port;
    for(const [method,path] of forbidden)check(await r.get(site,path,{method}),404,'application/json');
    check(await r.get(site,route,{headers:{Origin:'https://'+other}}),403,'application/json');
    check(await r.get(site,route,{headers:{Host:other}}),421,'application/json');
  }
  assert.equal(h.received.length,0);
  assert.equal(dispatches(h.f),0);
});

test('static HTTPS remains isolated even while a healthy test listener exists',async t=>{
  const h=await setup(t);
  await h.start();
  const r=await proxy(t);
  for(const site of hosts){
    const then=performance.now();
    const reply=await r.get(site,route);
    check(reply,502,'application/json');
    assert.equal(monitor(reply,'static',h.received.length,Math.ceil(performance.now()-then)).reason,'expected-offline');
  }
  assert.equal(h.received.length,0);
});

test('shutdown closes an accepted idle socket and disconnects once',async t=>{
  const h=await setup(t);
  const {port,stop}=await h.start();
  const accepted=once(h.server(),'connection',{signal:AbortSignal.timeout(5000)});
  const socket=createConnection({host:loopback,port});
  t.after(()=>socket.destroy());
  const closed=new Promise((resolve,reject)=>{
    socket.on('error',e=>{if(e.code!=='ECONNRESET')reject(e);});
    socket.once('close',resolve);
  });
  await accepted;
  const first=stop();
  assert.equal(first,stop());
  await first;
  await closed;
  assert.equal(h.server().listening,false);
  assert.equal(h.server().address(),null);
  assert.equal(disconnects(h.f),1);
  assert.equal(h.f.connection.readyState,0);
  assert.equal(h.received.length,0);
});
