// Offline dependency doubles for the reviewed repository modules only.
// A VM gives each case fresh imports and process state. It is not a sandbox for unknown code.
import vm from 'node:vm';
import {EventEmitter,once} from 'node:events';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {randomBytes} from 'node:crypto';

const src=new URL('../backend/src/',import.meta.url);
const sourceNames=['server.js','app.js','config/startup.js','config/stagingPolicy.js',
  'config/db.js','config/stagingHealth.js','config/stagingIndexes.js','utils/bookingApi.js'];
const planText=readFileSync(new URL('config/stagingIndexPlan.json',src),'utf8');
export const hostText=readFileSync(new URL('./stagingHost.example.json',import.meta.url),'utf8');
export const host=JSON.parse(hostText);
export const turn=()=>new Promise(resolve=>setImmediate(resolve));
export function staging() {
  const seed='offline.fixture.mongodb.net';
  return {
    NODE_ENV:'production', WATTHOOD_ENV:'staging', PORT:String(host.backend.port),
    MONGODB_DB_NAME:host.database.name, STAGING_MONGODB_HOST:seed,
    MONGODB_URI:'mongodb+srv://fixture:'+randomBytes(20).toString('hex')+'@'+seed+'/'+host.database.name,
    JWT_ACCESS_SECRET:randomBytes(32).toString('hex'), OTP_HASH_SECRET:randomBytes(32).toString('hex'),
    ADMIN_ORIGIN:host.admin, CORS_ORIGINS:[host.customer,host.admin].join(',')
  };
}

// Existing offline suites keep the in-memory HTTP double. The loopback
// suite may supply a server factory. Database and worker doubles stay fixed.
export function fixture(env={},fault='',local={},createHealthServer) {
  const events=[],logs=[],mounts=[],settings={},calls=[];
  const proc=Object.assign(new EventEmitter(),{env:{...env},exit:code=>events.push('exit '+code)});
  const log=(...parts)=>logs.push(parts.join(' '));
  const context=vm.createContext({process:proc,console:{log,error:log},URL});
  // Build the synthetic catalog in the module's realm to preserve strict prototype comparisons.
  const plan=vm.runInContext('JSON.parse('+JSON.stringify(planText)+')',context);
  const names=Object.keys(plan);
  const models=Object.fromEntries(names.map(name=>[name,{
    collection:{name},schema:{indexes:()=>plan[name].map(({key,...opts})=>[key,opts])}
  }]));
  if(fault==='schema')delete models[names[0]];
  const db={
    databaseName:fault==='target'?'other':host.database.name,
    admin:()=>({command:async query=>{
      if(query.hello!==1)throw new Error('Unexpected command');
      events.push('hello');
      return {setName:fault==='replica'?'':'fixture',isWritablePrimary:fault!=='primary'};
    }}),
    listCollections:(_filter,{nameOnly})=>{
      events.push(nameOnly?'names':'options');
      return {toArray:async()=>names.map(name=>({name,type:'collection',options:{}}))};
    },
    command:async query=>{
      if(query.ping===1) {
        events.push('ping');
        if(fault==='ping')throw new Error('fixture-private-detail');
        return {ok:1};
      }
      const name=query.listIndexes;
      if(!names.includes(name)||query.includeBuildUUIDs!==true)throw new Error('Unexpected command');
      events.push('read '+name);
      const firstBatch=[{name:'_id_',key:{_id:1}},...plan[name]];
      if(fault==='index' && name===names[0])firstBatch.pop();
      if(fault==='lost')connection.readyState=0;
      return {cursor:{id:0,firstBatch}};
    }
  };
  const connection={readyState:0,db};
  const mongoose={
    models,connection,
    set(key,value){events.push('set '+key);settings[key]=value;},
    async connect(uri,opts){
      events.push('connect');
      calls.push({sameUri:uri===env.MONGODB_URI,options:{...opts}});
      if(fault==='connect')throw new Error('fixture-private-detail');
      connection.name=opts.dbName;
      connection.readyState=1;
      return {connection};
    },
    async disconnect(){
      events.push('disconnect');
      if(fault==='disconnect')throw new Error('fixture-private-detail');
      connection.readyState=0;
    }
  };
  const server=new EventEmitter();
  let handler,health,port;
  server.listen=(value,address)=>{
    port=value;
    events.push('bind '+address+' '+value);
    queueMicrotask(()=>fault==='bind'?server.emit('error',new Error('fixture-private-detail')):server.emit('listening'));
  };
  server.address=()=>({port});
  server.close=done=>{events.push('close');queueMicrotask(done);};
  server.closeAllConnections=()=>events.push('close connections');
  function request(method,url) {
    const result={};
    handler({method,url},{
      setHeader(k,v){result[k]=v;},writeHead(code){result.code=code;},
      end(text){result.body=JSON.parse(text);},
      status(code){result.code=code;return this;},json(body){result.body={...body};}
    });
    return result;
  }
  const app=(req,res)=>{events.push('dispatch');return health(req,res);};
  app.use=(...args)=>{if(typeof args[0]==='string')mounts.push(args[0]);};
  app.get=(path,fn)=>{settings.healthPath=path;health=fn;};
  app.listen=(value,ready)=>{events.push('app.listen '+value);ready();return server;};
  const noop=()=>{};
  const express=Object.assign(()=>app,{json:noop,urlencoded:noop});
  const morgan=Object.assign(format=>{settings.format=format;},{token:(k,v)=>{settings[k]=v;}});
  const worker=name=>()=>{events.push(name);return {stop:async()=>{events.push('stop '+name);}};};
  const doubles=new Map(Object.entries({
    dotenv:{default:{config:()=>{events.push('dotenv');Object.assign(proc.env,local);}}},
    mongoose:{default:mongoose},express:{default:express},morgan:{default:morgan},
    cors:{default:opts=>{settings.cors=opts;}},helmet:{default:noop},'cookie-parser':{default:noop},
    '@watthood/shared':{HEALTH_ROUTE:host.backend.path},
    'node:http':{createServer:createHealthServer ?? (fn=>{handler=fn;return server;})},'node:events':{once},
    'node:util':{isDeepStrictEqual},
    'node:fs':{readFileSync:url=>{
      if(url.href!==new URL('config/stagingIndexPlan.json',src).href)throw new Error('Unexpected read');
      return planText;
    }},
    './middleware/error.middleware.js':{notFound:noop,errorHandler:noop},
    './utils/jwt.js':{getAccessTokenSecret:()=>events.push('jwt')},
    './utils/otp.js':{getOtpSecret:()=>events.push('otp')},
    './utils/bookingScheduler.js':{startBookingScheduler:worker('scheduler')},
    './utils/notificationWorker.js':{startNotificationWorker:worker('worker')},
    './services/bookingLifecycle.service.js':{expireRequestedBookings:noop},
    './services/notificationDelivery.service.js':{processBookingNotifications:noop},
    './services/bookingReservation.service.js':{verifyReservationIndexes:()=>events.push('reservation')},
    './services/adminAuth.service.js':{initializeAdminIndexes:()=>events.push('admin indexes')},
    './utils/adminSecurity.js':{validateAdminConfig:()=>events.push('admin config')}
  }));
  const cache=new Map();
  function link(id,parent) {
    const key=id.startsWith('.')?new URL(id,parent.identifier).href:id;
    if(cache.has(key))return cache.get(key);
    const options={identifier:key,context};
    let mod;
    if(sourceNames.some(name=>new URL(name,src).href===key)){
      mod=new vm.SourceTextModule(readFileSync(new URL(key),'utf8'),{
        ...options,initializeImportMeta(meta){meta.url=key;},
        importModuleDynamically:async (name,ref)=>{
          if(name!=='./config/stagingHealth.js')throw new Error('Unexpected dynamic import');
          return evaluate(link(name,ref));
        }
      });
    }else{
      let exports=doubles.get(id);
      if(/^\.\/routes\/[a-zA-Z]+\.routes\.js$/.test(id))exports={default:noop};
      if(/^\.\/models\/[a-zA-Z]+\.model\.js$/.test(id))exports={default:{
        init:()=>events.push('init'),createIndexes:()=>events.push('createIndexes')
      }};
      if(!exports)throw new Error('Unexpected dependency');
      mod=new vm.SyntheticModule(Object.keys(exports),function(){
        for(const [k,v] of Object.entries(exports))this.setExport(k,v);
      },options);
    }
    cache.set(key,mod);
    return mod;
  }
  async function evaluate(mod){
    if(mod.status==='unlinked')await mod.link(link);
    await mod.evaluate();
    return mod;
  }
  async function load(name){
    if(!sourceNames.includes(name))throw new Error('Unexpected entry');
    const mod=await evaluate(link('./'+name,{identifier:src.href}));
    // server.js starts an async function without exporting its promise. All doubles use microtasks.
    await turn();
    return mod.namespace;
  }
  return {events,logs,mounts,settings,calls,proc,connection,server,request,load};
}
