// Local A4 rehearsal only. No production login, identity provider or credential files.
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:https';
import {admin,customer,route,routingHosts} from './stagingRouting.mjs';

export function rehearsalSession(owner,disconnect,{now=()=>performance.now(),schedule=setTimeout,cancel=clearTimeout}={}){
  if(typeof owner!=='symbol' || typeof disconnect!=='function') throw Error('Test owner required');
  let active=null,stopped=false;
  function retire(which){
    if(!which || active!==which) return false;
    active=null;
    cancel(which.timer);
    which.secret.fill(0);
    disconnect();
    return true;
  }
  function checkTime(){
    if(active && !(now()<active.deadline)) retire(active);
    return !!active;
  }
  function grant(identity,duration){
    if(stopped || identity!==owner || !Number.isSafeInteger(duration) || duration<1 ||
       duration>120000 || checkTime()) throw Error('Grant unavailable');
    const start=now();
    if(!Number.isFinite(start))throw Error('Missing test clock');
    const current={secret:randomBytes(32),deadline:start+duration};
    current.timer=schedule(()=>retire(current),duration);
    active=current;
    return 'Bearer '+current.secret.toString('hex');
  }
  function accepts(values){
    if(!checkTime() || !Array.isArray(values) || values.length!==1 ||
       typeof values[0]!=='string' || !/^Bearer [a-f0-9]{64}$/.test(values[0]))return false;
    return timingSafeEqual(active.secret,Buffer.from(values[0].slice(7),'hex'));
  }
  return {
    grant,accepts,
    revoke:()=>retire(active),
    stop(){
      if(stopped)return;
      stopped=true;
      if(!retire(active))disconnect();
    }
  };
}

// Accept only the two test names, ephemeral loopback port and local maps.
// No request, including the simulated health response, can reach an upstream.
export async function openAccess({tls,sites,owner,clock}){
  const hosts=routingHosts('package');
  if(hosts.join(',')!=='app.stage.example.test,admin.stage.example.test' ||
     !Array.isArray(sites) || sites.length!==2 || !sites.every(m=>m instanceof Map && Buffer.isBuffer(m.get('index.html'))))
    throw Error('Invalid local fixtures');
  const sockets=new Set();
  let closing;
  const session=rehearsalSession(owner,()=>{for(const s of sockets)s.destroy();},clock);
  const types={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2'};
  const server=createServer({key:tls.key,cert:tls.cert,minVersion:'TLSv1.2'},(req,res)=>{
    const i=hosts.indexOf(req.socket.servername);
    const h=req.headersDistinct;
    const authority=hosts[i]+':'+req.socket.localPort;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    function deny(status){
      res.writeHead(status,{'Content-Type':'application/json','Connection':'close'});
      res.end(status===502?'{"success":false,"message":"Health unavailable"}':'{"success":false}');
    }
    if(i<0 || h.host?.length!==1 || h.host[0]!==authority)return deny(421);
    if(h.origin && (h.origin.length!==1 || h.origin[0]!=='https://'+authority))return deny(403);
    if(h.cookie || !session.accepts(h.authorization))return deny(403);
    if(!['GET','HEAD'].includes(req.method) || h['transfer-encoding'] ||
       (h['content-length'] && h['content-length'][0]!=='0'))return deny(404);
    const key=route(i?admin:customer,req.method,req.url);
    if(key==='health')return deny(502);
    const bytes=key && sites[i].get(key);
    if(!Buffer.isBuffer(bytes))return deny(404);
    res.writeHead(200,{'Content-Type':types[key.split('.').at(-1)],'Content-Length':bytes.length});
    res.end(req.method==='HEAD'?undefined:bytes);
  });
  server.keepAliveTimeout=60000;
  server.on('connection',socket=>{
    sockets.add(socket);
    socket.once('close',()=>sockets.delete(socket));
    if(closing)socket.destroy();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const {port,address}=server.address();
  function stop(){
    if(!closing){
      closing=new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
      session.stop();
    }
    return closing;
  }
  return {address,port,grant:session.grant,revoke:session.revoke,stop};
}
