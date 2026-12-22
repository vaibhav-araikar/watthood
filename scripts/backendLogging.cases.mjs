// Exercise the real handlers directly and the real application through offline dependency doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fixture,host,staging,turn} from './backendConfigurationFixture.mjs';

const moduleText=readFileSync(new URL('../backend/src/middleware/error.middleware.js',import.meta.url),'utf8');
const marker='sample-private-value';
const request={url:'/sample/'+marker+'?q='+marker,path:'/sample/'+marker,params:{id:marker},
  headers:{authorization:marker,cookie:marker},body:{value:marker}};
const local={NODE_ENV:'development',MONGODB_URI:'fixture-only',MONGODB_DB_NAME:marker};
const health=host.backend.path;

async function handlers(){
  const lines=[];
  const log=(...args)=>lines.push(args);
  const context=vm.createContext({console:{log,error:log,warn:log,info:log,debug:log}});
  const mod=new vm.SourceTextModule(moduleText,{context});
  await mod.link(()=>{throw new Error('Unexpected middleware import');});
  await mod.evaluate();
  return {lines,...mod.namespace};
}
function response(headersSent=false){
  const calls=[];
  const res={
    headersSent,
    status(value){calls.push(['status',value]);return this;},
    json(body){calls.push(['json',{...body}]);return this;}
  };
  return {res,calls,next:error=>calls.push(['next',error])};
}
async function expectError(error,status){
  const {errorHandler,lines}=await handlers();
  const {res,calls,next}=response();
  errorHandler(error,request,res,next);
  assert.deepEqual(calls,[['status',status],['json',{success:false,
    message:status>=500?'Internal server error':'Invalid request'}]]);
  assert.deepEqual(lines,[['Request failed with status '+status]]);
}
async function boot(env=local,fault=''){
  const f=fixture(env,fault);
  await f.load('server.js');
  return f;
}
test('Express handler signatures are preserved',async()=>{
  const {notFound,errorHandler}=await handlers();
  assert.equal(notFound.length,2);
  assert.equal(errorHandler.length,4);
});
test('notFound returns a fixed 404 without request details',async()=>{
  const {notFound,lines}=await handlers();
  const {res,calls}=response();
  notFound(request,res);
  assert.deepEqual(calls,[['status',404],['json',{success:false,message:'Route not found'}]]);
  assert.deepEqual(lines,[]);
});
test('client error numbers preserve the generic client response',async()=>{
  for(const status of [400,401,403,404,409,413,415,422,429,499])await expectError({status},status);
});
test('server errors have a generic response and a numeric diagnostic',async()=>{
  for(const statusCode of [500,502,503,504,599])await expectError({statusCode},statusCode);
});
test('valid statusCode takes precedence over status',()=>expectError({statusCode:409,status:503},409));
test('invalid statusCode can fall back to a valid numeric status',()=>expectError({statusCode:marker,status:413},413));
test('non-errors and non-integer status values fall back to 500',async()=>{
  for(const status of [0,200,302,399,600,-1,401.5,NaN,Infinity,'404',true,marker])await expectError({status},500);
});
test('empty or primitive throws cannot expose untrusted data',async()=>{
  for(const error of [undefined,null,marker,42,{}])await expectError(error,500);
});
test('objects are never coerced for logging or response status',async()=>{
  let converted=false;
  const status={toString(){converted=true;return marker;}};
  await expectError({statusCode:status,status},500);
  assert.equal(converted,false);
});
test('a failing status accessor yields a generic response',()=>
  expectError({get statusCode(){throw new Error(marker);}},500));
test('driver detail, cause, stack, headers and request data stay out of output',()=>
  expectError(Object.assign(new Error(marker),{stack:marker,cause:new Error(marker),headers:{cookie:marker},
    code:marker,name:marker,details:{value:marker},status:503}),503));
test('started responses delegate exactly once without forwarding private fields',async()=>{
  const {errorHandler,lines}=await handlers();
  const {res,calls,next}=response(true);
  const err=Object.assign(new Error(marker),{headers:{cookie:marker},code:marker,cause:new Error(marker)});
  errorHandler(err,request,res,next);
  assert.equal(calls.length,1);
  const [[kind,forwarded]]=calls;
  assert.equal(kind,'next');
  assert.notEqual(forwarded,err);
  assert.equal(forwarded.name,'Error');
  assert.equal(forwarded.message,'Response already started');
  assert.equal(forwarded.stack,'Error: Response already started');
  for(const key of ['headers','cause','code','status','statusCode'])assert.equal(forwarded[key],undefined);
  assert.deepEqual(lines,[]);
});
test('application still mounts the two handlers after all route declarations',async()=>{
  // Check actual use order with a minimal Express registration double.
  const calls=[];
  const app={use:(...args)=>calls.push(args),get:(...args)=>calls.push(args)};
  const noop=()=>{};
  const express=Object.assign(()=>app,{json:noop,urlencoded:noop});
  const morgan=Object.assign(noop,{token:noop});
  const {notFound,errorHandler}=await handlers();
  const context=vm.createContext({process:{env:local}});
  const source=readFileSync(new URL('../backend/src/app.js',import.meta.url),'utf8');
  const mod=new vm.SourceTextModule(source,{context});
  await mod.link(id=>{
    const values=id==='./middleware/error.middleware.js'?{notFound,errorHandler}:
      id==='@watthood/shared'?{HEALTH_ROUTE:health}:
      {default:id==='express'?express:id==='morgan'?morgan:noop};
    return new vm.SyntheticModule(Object.keys(values),function(){
      for(const [key,value] of Object.entries(values))this.setExport(key,value);
    },{context});
  });
  await mod.evaluate();
  assert.deepEqual(calls.slice(-2),[[notFound],[errorHandler]]);
});
test('only the exact health path can appear in the request path token',async()=>{
  const f=await boot();
  const token=f.settings['safe-path'];
  assert.equal(f.settings.format,':method :safe-path :status :response-time ms');
  assert.equal(token({path:health,url:health+'?q='+marker}),health);
  for(const path of ['/',request.path,health+'/',health+'/'+marker,'/api/v1/bookings/'+marker,
    '/api/v1/admin/operations/'+marker,'/api/v1/auth/'+marker,undefined]){
    assert.equal(token({...request,path}),'[redacted]');
  }
});
test('development still uses the configured database without logging it',async()=>{
  const f=await boot();
  assert.equal(f.calls[0].options.dbName,marker);
  assert.ok(f.logs.includes('MongoDB connected successfully'));
  assert.ok(!f.logs.join(' ').includes(marker));
  assert.ok(!f.logs.join(' ').includes(local.MONGODB_URI));
});
test('listener failures keep known labels and reduce unknown ones to Error',async()=>{
  for(const code of ['EACCES','EADDRINUSE','EADDRNOTAVAIL',marker,undefined]){
    const f=await boot();
    f.server.emit('error',Object.assign(new Error(marker),{code,name:marker}));
    await turn();
    assert.equal(f.logs.at(-1),'Server error: '+(code && code!==marker?code:'Error'));
    assert.deepEqual(f.events.slice(-2),['disconnect','exit 1']);
  }
});
test('unreadable listener code cannot interrupt the simulated shutdown',async()=>{
  const f=await boot();
  f.server.emit('error',{get code(){throw new Error(marker);}});
  await turn();
  assert.equal(f.logs.at(-1),'Server error: Error');
  assert.deepEqual(f.events.slice(-2),['disconnect','exit 1']);
});
test('startup failure hides the configured target and raw driver message',async()=>{
  const f=await boot(local,'connect');
  assert.deepEqual(f.logs,['Backend startup failed: Error']);
  assert.equal(f.events.at(-1),'exit 1');
});
test('staging still declines non-health requests before the application',async()=>{
  const f=await boot(staging());
  assert.equal(f.request('GET',request.url).code,404);
  assert.ok(!f.events.includes('dispatch'));
  assert.equal(f.request('GET',health).code,200);
  assert.ok(!f.logs.join(' ').includes(marker));
});
test('staging failures print no private driver data',async()=>{
  for(const fault of ['connect','ping','index','bind']){
    const f=await boot(staging(),fault);
    assert.deepEqual(f.logs,['Backend startup failed: Error']);
    assert.deepEqual(f.events.slice(-2),['disconnect','exit 1']);
  }
});
