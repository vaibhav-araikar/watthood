// Exercise a loopback-only preview. All session material is generated here and discarded.
import {Agent,request} from 'node:https';
import {connect} from 'node:net';
import {once} from 'node:events';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {routingHosts} from './stagingRouting.mjs';
import {openAccess} from './stagingAccess.mjs';

function need(ok,reason){if(!ok)throw Error(reason);}
function bounded(promise,reason){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error(reason)),10000);
  })]).finally(()=>clearTimeout(timer));
}
async function verifyClosed(sockets,close){
  need(sockets.every(s=>!s.destroyed),'early-close');
  const waits=sockets.map(s=>new Promise(resolve=>s.once('close',resolve)));
  await bounded(Promise.all([...waits,close()]),'disconnect');
  need(sockets.every(s=>s.destroyed),'disconnect');
}
async function refused(port){
  const probe=connect({host:'127.0.0.1',port});
  try{
    let code;
    try{await bounded(once(probe,'connect'),'timeout');}catch(error){code=error.code;}
    need(code==='ECONNREFUSED','listener');
  }finally{probe.destroy();}
}

export async function drill(tls,sites){
  const hosts=routingHosts('package');
  const owner=Symbol('fixture');
  let moment=0,fire;
  // Advance time without making the result depend on how fast the machine is.
  const clock={now:()=>moment,schedule(fn){fire=fn;return fn;},cancel(fn){if(fire===fn)fire=undefined;}};
  const server=await openAccess({tls,sites,owner,clock});
  const agents=hosts.map(()=>new Agent({keepAlive:true,maxSockets:1,maxCachedSessions:0}));
  let second,idle;
  const hit=(i,path,auth,opt={})=>new Promise((resolve,reject)=>{
    const port=opt.port??server.port, host=hosts[i];
    const headers={Host:host+':'+port,...opt.headers};
    if(auth)headers.Authorization=auth;
    const req=request({hostname:'127.0.0.1',port,servername:host,ca:tls.cert,rejectUnauthorized:true,
      method:opt.method??'GET',path,agent:opt.keep?agents[i]:false,headers,
      minVersion:'TLSv1.2',signal:AbortSignal.timeout(10000)},res=>{
      const socket=res.socket,parts=[];
      const verified=socket.authorized && socket.remoteAddress==='127.0.0.1';
      let n=0;
      res.on('error',reject);
      res.on('data',b=>{
        if((n+=b.length)>33554432)res.destroy(Error('size'));
        else parts.push(b);
      });
      res.on('end',()=>resolve({status:res.statusCode,h:res.headers,body:Buffer.concat(parts),socket,
        local:verified && res.complete}));
    });
    req.on('error',reject);
    req.end();
  });
  const safe=(r,status)=>{
    need(r.local && r.status===status && r.h['cache-control']==='no-store' &&
      r.h['x-content-type-options']==='nosniff' && !('location' in r.h || 'set-cookie' in r.h ||
        'access-control-allow-origin' in r.h),'response');
  };
  async function denied(i,path,auth,status=403,opt={}){
    const r=await hit(i,path,auth,opt);
    safe(r,status);
    need(r.h['content-type']==='application/json' && r.body.toString()===(status===502?
      '{"success":false,"message":"Health unavailable"}':'{"success":false}'),'denial');
  }
  async function authorized(i,auth,name){
    const r=await hit(i,name==='index.html'?'/':'/'+name,auth,{keep:true});
    safe(r,200);
    need(r.body.equals(sites[i].get(name)) && Number(r.h['content-length'])===r.body.length,'bytes');
    return r.socket;
  }
  async function keepAlive(auth){
    const first=await Promise.all([0,1].map(i=>authorized(i,auth,'index.html')));
    await nextTurn();
    const again=await Promise.all([0,1].map(i=>authorized(i,auth,'index.html')));
    need(first[0]!==first[1] && again.every((s,i)=>s===first[i]),'reuse');
    return first;
  }
  const both=async(auth,port)=>{
    for(const i of [0,1]){
      await denied(i,'/',auth,403,{port});
      const file=[...sites[i].keys()].find(k=>k.endsWith('.js'));
      need(file,'inventory');
      await denied(i,'/'+file,auth,403,{port});
      await denied(i,'/api/v1/health',auth,403,{port});
    }
  };
  try{
    need(server.address==='127.0.0.1','listener');
    await both(null);
    const first=server.grant(owner,60000);
    const other='Bearer '+'0'.repeat(64);
    await both(other);
    let files=0;
    for(const i of [0,1]){
      for(const name of sites[i].keys()){await authorized(i,first,name);files++;}
      await denied(i,'/api/v1/health',first,502);
      await denied(i,'/control/release.json',first,404);
      await denied(i,i?'/api/v1/admin/auth/login':'/api/v1/auth/login',first,404,{method:'POST'});
      await denied(i,'/',first,403,{headers:{Cookie:'demo=1'}});
      await denied(i,'/',first,403,{headers:{Origin:'https://'+hosts[1-i]+':'+server.port}});
      await denied(i,'/',first,421,{headers:{Host:hosts[1-i]+':'+server.port}});
    }
    await verifyClosed(await keepAlive(first),()=>need(server.revoke(),'revocation'));
    await both(first);
    const expiring=server.grant(owner,60000);
    need(first!==expiring,'reuse');
    await both(first);
    const expiringSockets=await keepAlive(expiring);
    await verifyClosed(expiringSockets,()=>{moment+=60000;fire();});
    await both(expiring);
    const last=server.grant(owner,60000);
    need(last!==first && last!==expiring,'reuse');
    await both(expiring);
    idle=connect({host:'127.0.0.1',port:server.port});
    idle.on('error',()=>{});
    await bounded(once(idle,'connect'),'listener');
    const live=await keepAlive(last);
    await verifyClosed([...live,idle],server.stop);
    await refused(server.port);
    second=await openAccess({tls,sites,owner,clock});
    await both(last,second.port);
    await both(first,second.port);
    await second.stop();
    await refused(second.port);
    return {files,revoked:2,expired:2,stopped:3,restartDenied:true,closed:2};
  }finally{
    idle?.destroy();
    for(const a of agents)a.destroy();
    await Promise.all([server.stop(),second?.stop()]);
  }
}
