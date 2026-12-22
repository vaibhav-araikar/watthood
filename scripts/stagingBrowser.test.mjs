import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {childEnvironment,channel,expectedDenial,monitor,stale} from './stagingBrowser.mjs';
import {openRouting} from './stagingRouting.mjs';
const origin='https://app.example.test:45678';
const login=origin+'/api/v1/auth/login';
const event=(method,params)=>({method,params});

test('Keep project secrets, inherited proxy overrides and Node options out of the browser',()=>{
  const env={PATH:'example',TEMP:'temp',NODE_OPTIONS:'private',JWT_ACCESS_SECRET:'secret',
    MONGODB_URI:'secret',WATTHOOD_TEST_MONGO_URI:'private',HTTPS_PROXY:'proxy',SSLKEYLOGFILE:'private'};
  assert.deepEqual(childEnvironment(env),{PATH:'example',TEMP:'temp'});
});
test('Only the expected test origin, path and port qualify for a denial',()=>{
  assert.ok(expectedDenial(login,45678));
  assert.ok(expectedDenial(origin+stale,45678));
  assert.ok(expectedDenial('https://admin.example.test:45678/api/v1/admin/auth/login',45678));
  for (const url of [login+'?debug',origin+'/api/v1/admin/auth/login',origin+'/api/v1/bookings',
    login.replace('https:','http:'),login.replace('45678','45679')]) assert.ok(!expectedDenial(url,45678));
});
test('Record expected 404s and fail on a successful login or unrelated missing asset',()=>{
  const m=monitor(45678);
  const reply=(url,status)=>m.accept(event('Network.responseReceived',{response:{url,status}}));
  reply(login,404);
  assert.equal(m.count(login),1);
  assert.deepEqual(m.issues(),[]);
  reply(login,200);
  assert.deepEqual(m.issues(),['unexpected response']);
  const other=monitor(45678);
  other.accept(event('Network.responseReceived',{response:{url:origin+'/assets/a.js',status:404}}));
  assert.deepEqual(other.issues(),['unexpected response']);
});
test('Report unexpected browser errors without printing private content',()=>{
  const m=monitor(45678);
  m.accept(event('Log.entryAdded',{entry:{level:'error',source:'network',url:login,text:'404'}}));
  assert.deepEqual(m.issues(),[]);
  m.accept(event('Log.entryAdded',{entry:{level:'error',source:'security',text:'private'}}));
  m.accept(event('Runtime.exceptionThrown',{text:'private'}));
  m.accept(event('Runtime.consoleAPICalled',{type:'error',args:['private']}));
  assert.deepEqual(m.issues(),['unexpected browser log','script exception','console error']);
});
test('Reject unexpected API operations and off-site requests',()=>{
  const m=monitor(45678);
  const request=(url,method)=>m.accept(event('Network.requestWillBeSent',{request:{url,method}}));
  request(login,'POST');
  request(origin+'/assets/a.js','GET');
  assert.deepEqual(m.issues(),[]);
  request(login,'GET');
  request('https://another.example.test/','GET');
  assert.deepEqual(m.issues(),['unexpected API call','external request']);
});
test('Correlate split browser messages and out-of-order responses',async ()=>{
  const input=new PassThrough(),output=new PassThrough(),events=[];
  const pipe=channel(input,output,msg=>events.push(msg.method));
  const a=pipe.send('Page.enable'),b=pipe.send('Runtime.enable');
  input.write('{"id":2,"res');
  input.write('ult":2}\0{"method":"Page.loadEventFired"}\0{"id":1,"result":1}\0');
  assert.deepEqual(await Promise.all([a,b]),[1,2]);
  assert.deepEqual(events,['Page.loadEventFired']);
  pipe.close();
});
test('Malformed messages stop the controller and reject pending work',async ()=>{
  const input=new PassThrough(),pipe=channel(input,new PassThrough(),()=>{});
  const result=pipe.send('Page.enable');
  input.write('bad\0');
  await assert.rejects(result,/pipe closed/);
  await assert.rejects(pipe.send('Page.enable'),/closed/);
});
test('Offline browser mode cannot also select an upstream port',async ()=>{
  await assert.rejects(openRouting({offline:true,port:5000}),/Invalid loopback port/);
});
