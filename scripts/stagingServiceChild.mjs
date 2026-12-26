// Only the local rehearsal controller forks this entry. No production imports or credentials.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {fixture,host,hostText,staging,turn} from './backendConfigurationFixture.mjs';
import {checkHost} from './stagingHost.mjs';

const requireState=ok=>{if(!ok)throw Error();};
const readyLabel='Staging health ready on loopback. Application routes remain closed.';
const refusals=['connect','primary','schema','index','lost','bind'];
const fault=process.argv[2];
const address='127.0.0.1';
let server,closing=false,finished=false;
const watchdog=setTimeout(()=>process.exit(70),30000);
function abort(){
  // An incomplete lifecycle is always a failed test, never a readiness response.
  process.exit(70);
}
process.on('uncaughtException',abort);
process.on('unhandledRejection',abort);
process.once('disconnect',()=>{if(!finished)abort();});
function finish(kind,code,details={}){
  requireState(!finished && process.connected && !server?.listening);
  finished=true;
  process.exitCode=code;
  process.send({kind,...details},error=>{
    if(error)abort();
    clearTimeout(watchdog);
    if(process.connected)process.disconnect();
  });
}

async function boot(){
  requireState(process.connected && process.send && process.argv.length===3);
  requireState([...refusals,'healthy','disconnect'].includes(fault));
  requireState(!Object.keys(process.env).some(k=>
    /^(?:NODE_OPTIONS|NODE_PATH|CREDENTIALS_DIRECTORY|PORT|WATTHOOD_|MONGODB_|STAGING_|JWT_|OTP_|ADMIN_|BOOKING_)/i.test(k)));
  const env=staging();
  const sockets=new Set();
  let binds=0;
  function transport(handle){
    requireState(!server && reads()===23 && f.connection.readyState===1);
    server=createServer((req,res)=>{
      // The fixture supplies the health route only. Emulate the two Express response methods it uses.
      res.status=status=>{res.statusCode=status;return res;};
      res.json=data=>{
        res.setHeader('Content-Type','application/json; charset=utf-8');
        res.end(JSON.stringify(data));
      };
      handle(req,res);
    });
    server.on('connection',socket=>{
      sockets.add(socket);
      socket.once('close',()=>sockets.delete(socket));
    });
    const listen=server.listen.bind(server);
    server.listen=(port,ip)=>{
      requireState(++binds===1 && port===5000 && ip===address);
      if(fault==='bind'){
        queueMicrotask(()=>server.emit('error',new Error('synthetic bind refusal')));
        return server;
      }
      // Check the requested port but let the OS choose a temporary port for the rehearsal.
      return listen(0,address);
    };
    return server;
  }
  const f=fixture(env,fault,{},transport);
  const reads=()=>f.events.filter(x=>x.startsWith('read ')).length;
  const count=name=>f.events.filter(x=>x===name).length;
  const safe=()=>!f.events.some(x=>/^(?:dotenv|app\.listen|init|createIndexes|scheduler|worker|admin |reservation)/.test(x));
  const {startupPolicy}=await f.load('config/stagingPolicy.js');
  const values=Object.fromEntries(host.runtimeReferences.map(k=>[k,env[k]]));
  requireState(checkHost(hostText,values,startupPolicy).checkOnly);
  await f.load('server.js');
  // The entry starts asynchronously. Require the actual readiness or failure event.
  while(!f.logs.length)await turn();
  requireState(safe() && f.calls.length===1 && f.calls[0].sameUri);
  const opts=f.calls[0].options;
  requireState(opts.tls===true && opts.autoCreate===false && opts.autoIndex===false);
  if(refusals.includes(fault)){
    requireState(f.logs.length===1 && f.logs[0]==='Backend startup failed: Error');
    requireState(count('exit 1')===1 && count('disconnect')===1 && f.connection.readyState===0);
    requireState(binds===(fault==='bind'?1:0) && !server?.listening);
    requireState(f.proc.listenerCount('SIGINT')===0 && f.proc.listenerCount('SIGTERM')===0);
    return finish('refused',1,{fault,binds});
  }
  requireState(f.logs.length===1 && f.logs[0]===readyLabel && reads()===23 && binds===1);
  requireState(server.listening && server.address().address===address && f.settings.healthPath===host.backend.path);
  requireState(f.proc.listenerCount('SIGINT')===1 && f.proc.listenerCount('SIGTERM')===1);
  let armed=false,accepted=false;
  async function shutdown(signal,delivery){
    if(closing)return;
    closing=true;
    const closed=once(server,'close');
    requireState(f.proc.emit(signal));
    await closed;
    await turn();
    const failed=fault==='disconnect';
    requireState(accepted && !server.listening && server.address()===null && count('disconnect')===1);
    requireState(safe() && count('dispatch')===1);
    if(failed){
      requireState(f.proc.exitCode===1 && f.logs.length===2 && f.logs[1]==='Staging shutdown failed');
    }else{
      requireState(f.proc.exitCode===undefined && f.logs.length===1 && f.connection.readyState===0);
    }
    finish(failed?'cleanup-failed':'stopped',failed?1:0,{signal,delivery});
  }
  for(const sig of ['SIGTERM','SIGINT']){
    if(process.platform==='linux')process.once(sig,()=>shutdown(sig,'os'));
  }
  process.on('message',message=>{
    requireState(!closing);
    if(message==='arm' && !armed){
      armed=true;
      server.once('connection',socket=>{
        requireState(sockets.has(socket));
        accepted=true;
        process.send({kind:'accepted'});
      });
      process.send({kind:'armed'});
      return;
    }
    requireState(accepted && (message==='SIGTERM'||message==='SIGINT'));
    shutdown(message,'ipc');
  });
  process.send({kind:'ready',port:server.address().port});
}
boot().catch(abort);
