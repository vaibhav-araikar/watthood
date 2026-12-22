import test from 'node:test';
import assert from 'node:assert/strict';
import {checkHost,checkPlan} from './stagingHost.mjs';
import {readFileSync} from 'node:fs';
import {fixture,host,hostText,staging,turn} from './backendConfigurationFixture.mjs';

const dev={NODE_ENV:'development',MONGODB_URI:'fixture-only'};
const path=host.backend.path;
const count=(f,name)=>f.events.filter(v=>v===name).length;
const bound=f=>f.events.some(v=>/^(bind |app\.listen )/.test(v));
async function boot(env=staging(),fault=''){
  const f=fixture(env,fault);
  await f.load('server.js');
  return f;
}
async function stop(f){
  f.proc.emit('SIGTERM');
  f.proc.emit('SIGINT');
  await turn();
}
test('local dotenv can resolve development only',async()=>{
  const f=fixture({},'',dev);
  const {startup}=await f.load('config/startup.js');
  assert.equal(startup.mode,'development');
  assert.ok(Object.isFrozen(startup));
  assert.deepEqual(f.events,['dotenv']);
  for(const local of [{},staging(),{NODE_ENV:'test'}]){
    const bad=fixture({},'',local);
    await assert.rejects(bad.load('server.js'),/Expected a local development environment/);
    assert.deepEqual(bad.events,['dotenv']);
  }
});
test('production alone and unknown environment pairs stop before app initialization',async()=>{
  for(const fields of [{WATTHOOD_ENV:undefined},{WATTHOOD_ENV:'production'},
    {NODE_ENV:'development'},{NODE_ENV:undefined},{NODE_ENV:'test',WATTHOOD_ENV:undefined}]){
    const f=fixture({...staging(),...fields});
    await assert.rejects(f.load('server.js'),/configuration: environment$/);
    assert.deepEqual(f.events,[]);
    assert.equal(f.mounts.length,0);
  }
});
test('development refuses declared staging targets',async()=>{
  for(const fields of [{STAGING_MONGODB_HOST:'example.test'},{MONGODB_DB_NAME:'WattHood_Staging'}]){
    const f=fixture({...dev,...fields});
    await assert.rejects(f.load('server.js'),/configuration: development target$/);
    assert.deepEqual(f.events,['dotenv']);
  }
});
test('Step 313 host example agrees with the repository policy and index plan',async()=>{
  const {startupPolicy}=await fixture().load('config/stagingPolicy.js');
  const env=staging();
  const refs=Object.fromEntries(host.runtimeReferences.map(key=>[key,env[key]]));
  assert.deepEqual(checkHost(hostText,refs,startupPolicy),{checkOnly:true,release:'HOLD'});
  const plan=readFileSync(new URL('../backend/src/config/stagingIndexPlan.json',import.meta.url));
  assert.deepEqual(checkPlan(plan),{collections:23,indexes:52});
  const result=startupPolicy(env);
  assert.ok(Object.isFrozen(result));
  assert.deepEqual({...result},{mode:'staging',port:5000,dbName:'watthood_staging'});
});
test('host check uses a narrower SRV format than startup',async()=>{
  const {startupPolicy}=await fixture().load('config/stagingPolicy.js');
  const env=staging();
  env.MONGODB_URI+='?retryWrites=true&w=majority';
  assert.equal(startupPolicy(env).mode,'staging');
  const refs=Object.fromEntries(host.runtimeReferences.map(key=>[key,env[key]]));
  assert.throws(()=>checkHost(hostText,refs,startupPolicy),/Private staging check rejected/);
});
const s=staging();
for(const [label,rows] of [
  ['PORT',[{PORT:undefined},{PORT:'0'},{PORT:'65536'},{PORT:'05000'}]],
  ['MONGODB_DB_NAME',[{MONGODB_DB_NAME:undefined},{MONGODB_DB_NAME:'watthood_dev'}]],
  ['MongoDB target',[{MONGODB_URI:undefined},{STAGING_MONGODB_HOST:'different.fixture.mongodb.net'},
    {MONGODB_URI:s.MONGODB_URI.replace('watthood_staging','other')},{MONGODB_URI:s.MONGODB_URI+'?tls=false'}]],
  ['HTTPS origins',[{CORS_ORIGINS:host.admin+','+host.admin},{ADMIN_ORIGIN:'https://other.example.test'},
    {CORS_ORIGINS:'http://example.test,'+host.admin},{CORS_ORIGINS:undefined}]],
  ['independent secrets',[{JWT_ACCESS_SECRET:undefined},{OTP_HASH_SECRET:'00'.repeat(32)},
    {OTP_HASH_SECRET:s.JWT_ACCESS_SECRET.toUpperCase()},{JWT_ACCESS_SECRET:'short'}]],
  ['feature switches',[{ADMIN_AUTH_ENABLED:'true'},{BOOKING_API_TEST_ENABLED:'true'},{EMAIL_TEST_ENABLED:'1'}]],
  ['delivery modes',[{EMAIL_DELIVERY_MODE:'active'},{SMS_DELIVERY_MODE:'test'}]],
  ['test or delivery credentials',['WATTHOOD_TEST_MONGO_URI','CHARGING_AUTH_TEST_KEY','ADMIN_TOTP_ENCRYPTION_KEY',
    'OTP_DEV_USER_ID','EMAIL_TEST_TO','RESEND_API_KEY','GMAIL_USER','GMAIL_APP_PASSWORD'].map(k=>({[k]:'fixture-only'}))]
]){
  test('invalid '+label+' rejected with a field label before any connection',async()=>{
    for(const fields of rows){
      const f=fixture({...s,...fields});
      await assert.rejects(f.load('server.js'),err=>err.message==='Invalid staging configuration: '+label);
      assert.deepEqual(f.events,[]);
      assert.deepEqual(f.logs,[]);
    }
  });
}
test('staging reads the catalog before loopback and skips all ordinary initialization',async()=>{
  const f=await boot({...staging(),ADMIN_AUTH_ENABLED:'false',BOOKING_API_TEST_ENABLED:'false',EMAIL_DELIVERY_MODE:'disabled'});
  assert.deepEqual(f.calls,[{sameUri:true,options:{dbName:'watthood_staging',autoCreate:false,
    autoIndex:false,serverSelectionTimeoutMS:15000,tls:true}}]);
  assert.equal(f.settings.autoCreate,false);
  assert.equal(f.settings.autoIndex,false);
  const names=Object.keys(JSON.parse(readFileSync(new URL('../backend/src/config/stagingIndexPlan.json',import.meta.url),'utf8')));
  assert.deepEqual(f.events,['jwt','set autoCreate','set autoIndex','connect','hello','ping','names','options',
    ...names.map(name=>'read '+name),'bind 127.0.0.1 5000']);
  assert.deepEqual(f.logs,['Staging health ready on loopback. Application routes remain closed.']);
});
test('application wiring keeps customer routes development-only and records both admin mounts',async()=>{
  const f=await boot();
  assert.deepEqual(f.mounts,['/api/v1/admin/auth','/api/v1/admin/operations']);
  assert.equal(f.settings.healthPath,path);
  assert.deepEqual([...f.settings.cors.origin],[host.customer,host.admin]);
  assert.equal(f.settings.cors.credentials,true);
  assert.equal(f.settings['safe-path']({path,url:path+'?fixture'}),path);
  assert.equal(f.settings.format,':method :safe-path :status :response-time ms');
});
test('staging passes only exact GET health through the HTTP wrapper',async()=>{
  const f=await boot();
  for(const [method,url] of [['GET','/'],['HEAD',path],['POST',path],['GET',path+'/'],['GET',path+'?fixture'],
    ...[...f.mounts,'/api/v1/bookings','/api/v1/auth'].map(route=>['GET',route])]){
    const res=f.request(method,url);
    assert.equal(res.code,404);
    assert.equal(res['Cache-Control'],'no-store');
    assert.deepEqual(res.body,{success:false,message:'Not found'});
  }
  assert.equal(count(f,'dispatch'),0);
  for(const state of [1,0]){
    f.connection.readyState=state;
    const res=f.request('GET',path);
    assert.equal(res.code,state?200:503);
    assert.equal(res['Cache-Control'],'no-store');
    assert.equal(res.body.success,Boolean(state));
    assert.equal(res.body.database,state?'connected':'disconnected');
    assert.deepEqual(Object.keys(res.body).sort(),['database','message','success','timestamp']);
  }
  assert.equal(count(f,'dispatch'),2);
});
for(const [fault,phase] of Object.entries({connect:'connect',target:'connect',replica:'hello',primary:'hello',
  ping:'ping',schema:'ping',index:'read',lost:'read',bind:'bind'})){
  test('staging stops and disconnects on '+fault+' failure',async()=>{
    const f=await boot(staging(),fault);
    assert.equal(bound(f),fault==='bind');
    assert.equal(f.events.at(-3).split(' ')[0],phase);
    assert.deepEqual(f.events.slice(-2),['disconnect','exit 1']);
    assert.equal(count(f,'disconnect'),1);
    assert.equal(f.connection.readyState,0);
    assert.equal(f.proc.listenerCount('SIGINT'),0);
    assert.deepEqual(f.logs,['Backend startup failed: Error']);
  });
}
test('both staging signals share one shutdown',async()=>{
  const f=await boot();
  await stop(f);
  assert.deepEqual(f.events.slice(-3),['close','close connections','disconnect']);
  assert.equal(count(f,'disconnect'),1);
  assert.equal(f.proc.exitCode,undefined);
});
test('staging disconnect failure marks exit without raw exception text',async()=>{
  const f=await boot(staging(),'disconnect');
  f.proc.emit('SIGTERM');
  await turn();
  assert.equal(f.proc.exitCode,1);
  assert.equal(f.logs.at(-1),'Staging shutdown failed');
  assert.equal(count(f,'disconnect'),1);
});
test('development requires URI before connecting',async()=>{
  const f=await boot({NODE_ENV:'development'});
  assert.deepEqual(f.events,['dotenv','jwt','exit 1']);
  assert.deepEqual(f.logs,['Backend startup failed: Error']);
});
test('ordinary development uses its fallback database and explicit index initialization',async()=>{
  const f=await boot(dev);
  assert.deepEqual(f.calls,[{sameUri:true,options:{dbName:'watthood_dev',serverSelectionTimeoutMS:10000}}]);
  assert.equal(count(f,'init'),4);
  assert.equal(count(f,'createIndexes'),11);
  assert.equal(count(f,'reservation'),1);
  assert.equal(count(f,'admin indexes'),0);
  assert.ok(f.mounts.includes('/api/v1/bookings'));
  assert.equal(f.events.at(-1),'app.listen 5000');
  await stop(f);
  assert.deepEqual(f.events.slice(-3),['close','disconnect','exit 0']);
});
test('worker activation requires development, the explicit test flag and a test database',async()=>{
  const {bookingApiEnabled}=await fixture().load('utils/bookingApi.js');
  const flagged={...dev,BOOKING_API_TEST_ENABLED:'true'};
  assert.equal(bookingApiEnabled({...flagged,NODE_ENV:'production'},'wh_test_fixture'),false);
  for(const [env,name] of [[dev,'wh_test_fixture'],[flagged,'watthood_dev'],[flagged,'wh_test_']]){
    const f=await boot({...env,MONGODB_DB_NAME:name});
    assert.equal(f.events.at(-1),'app.listen 5000');
    assert.equal(count(f,'scheduler')+count(f,'worker'),0);
  }
});
const testEnv={...dev,BOOKING_API_TEST_ENABLED:'true',MONGODB_DB_NAME:'wh_test_fixture'};
test('test worker doubles are stopped once on repeated signals',async()=>{
  const f=await boot(testEnv);
  assert.deepEqual(f.events.slice(-3),['app.listen 5000','scheduler','worker']);
  await stop(f);
  assert.deepEqual(f.events.slice(-5),['stop scheduler','stop worker','close','disconnect','exit 0']);
});
test('development listener error stops both worker doubles and logs a code only',async()=>{
  const f=await boot(testEnv);
  f.server.emit('error',Object.assign(new Error('fixture-private-detail'),{code:'EADDRINUSE'}));
  await turn();
  assert.deepEqual(f.events.slice(-4),['stop scheduler','stop worker','disconnect','exit 1']);
  assert.equal(f.logs.at(-1),'Server error: EADDRINUSE');
});
