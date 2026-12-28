// Disposable local MongoDB. Only a binary stream to its own loopback travels
// over a Docker exec pipe. Neither container receives project files or mounts.
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

export const mongoTag='docker.io/library/mongo:8.0';
const idOK=id=>/^sha256:[a-f0-9]{64}$/.test(id);
const containerID=id=>/^[a-f0-9]{64}$/.test(id);
const success=r=>r.status===0&&!r.signal&&!r.error;
const prefix='watthood-346-';
export function checkMongo(image){
  return Boolean(image?.Os==='linux' && idOK(image.Id) &&
    image.RepoTags?.some(t=>/^(?:(?:docker\.io\/)?library\/)?mongo:8\.0$/.test(t)) &&
    image.RepoDigests?.some(t=>/^(?:(?:docker\.io\/)?library\/)?mongo@sha256:[a-f0-9]{64}$/.test(t)) &&
    image.Config?.Env?.some(t=>/^MONGO_VERSION=8\.0\./.test(t)) &&
    !image.Config.Env.some(t=>/^(?:LD_PRELOAD|LD_LIBRARY_PATH|MONGO_INITDB_)/.test(t)) &&
    !image.Config.Healthcheck);
}
export function mongoImage(call,allow){
  let result=call(['image','inspect',mongoTag]);
  if(!success(result)){
    assert.ok(allow&&/no such (image|object)|not found/i.test(result.stderr||''));
    console.log('INFO | Downloading the official MongoDB 8.0 image once. Keep Docker Desktop running.');
    assert.ok(success(call(['image','pull','--quiet',mongoTag],undefined,1200000)));
    result=call(['image','inspect',mongoTag]);
  }
  assert.ok(success(result));
  const rows=JSON.parse(result.stdout);
  assert.equal(rows.length,1);assert.ok(checkMongo(rows[0]));
  return rows[0].Id;
}
export function argumentsFor(nonce,mongo,node,db){
  assert.match(nonce,/^[a-f0-9]{20}$/);
  assert.ok(idOK(mongo)&&idOK(node));
  const name=prefix+nonce+(db?'-pipe':'-db');
  const args=['run','--detach','--pull=never','--rm','--read-only','--cap-drop=ALL',
    '--security-opt=no-new-privileges=true','--pids-limit=300','--log-driver=none',
    '--label=watthood.lab='+nonce,'--name='+name,'--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777'];
  if(db){
    assert.ok(containerID(db));
    return [...args,'--network=container:'+db,'--user=1000:1000','--entrypoint=node',node,
      '-e','setTimeout(()=>process.exit(0),600000)'];
  }
  return [...args,'--network=none','--user=999:999',
    '--tmpfs=/data/db:rw,nosuid,nodev,noexec,size=1536m,mode=1777',
    '--tmpfs=/data/configdb:rw,nosuid,nodev,noexec,size=32m,mode=1777',
    '--entrypoint=mongod',mongo,'--dbpath','/data/db','--bind_ip','127.0.0.1',
    '--port','27017','--nounixsocket','--replSet','wh346_'+nonce,
    '--wiredTigerCacheSizeGB','0.25','--oplogSize','64','--quiet'];
}
export function inspectOwn(o,nonce,image,network){
  assert.ok(containerID(o.Id)&&o.Config.Labels?.['watthood.lab']===nonce&&o.Image===image);
  assert.equal(o.HostConfig.NetworkMode,network);
  assert.ok(o.HostConfig.ReadonlyRootfs&&o.State.Running);
  assert.ok(!Object.keys(o.HostConfig.PortBindings||{}).length&&!o.HostConfig.PublishAllPorts);
  assert.ok((o.Mounts??[]).every(m=>m.Type==='tmpfs'));
  assert.equal(o.Config.User,network==='none'?'999:999':'1000:1000');
  for(const path of network==='none'?['/data/db','/data/configdb','/tmp']:['/tmp']){
    assert.ok(o.HostConfig.Tmpfs?.[path] || o.Mounts?.some(m=>m.Type==='tmpfs'&&m.Destination===path));
  }
  assert.ok(o.HostConfig.CapDrop?.some(cap=>['ALL','CAP_ALL'].includes(cap))&&o.HostConfig.SecurityOpt.some(v=>v.startsWith('no-new-privileges')));
}
const transport=[
  'const s=require("node:net").connect(27017,"127.0.0.1");',
  's.on("error",()=>process.exit(2));',
  's.on("close",()=>process.exit(0));',
  'process.stdin.on("end",()=>s.end());process.stdin.pipe(s).pipe(process.stdout);'
].join('');
async function loopback(client,pipeId,work){
  const peers=new Set();
  const bridge=createServer(socket=>{
    if(peers.size>=16||socket.remoteAddress!=='127.0.0.1')return socket.destroy();
    const child=client.stream(['exec','-i',pipeId,'node','-e',transport]);
    const item={socket,child};peers.add(item);
    socket.setNoDelay();
    const close=()=>{
      socket.destroy();child.stdin.destroy();
      if(child.exitCode===null&&!child.killed)child.kill();
      peers.delete(item);
    };
    child.once('error',close);child.once('close',close);
    socket.once('error',close);socket.once('close',close);
    child.stdin.on('error',close);child.stdout.on('error',close);
    socket.pipe(child.stdin);child.stdout.pipe(socket);
  });
  bridge.listen(0,'127.0.0.1');await once(bridge,'listening');
  try{return await work(bridge.address().port);}
  finally{
    const done=new Promise(resolve=>bridge.close(resolve));
    for(const {socket} of peers)socket.destroy();
    await done;
  }
}
async function primary(mongoose,port,nonce){
  const uri='mongodb://127.0.0.1:'+port+'/?directConnection=true';
  const replica='wh346_'+nonce;
  const client=new mongoose.mongo.MongoClient(uri,{serverSelectionTimeoutMS:50000,
    connectTimeoutMS:10000,socketTimeoutMS:30000,maxPoolSize:2});
  try{
    await client.connect();
    const db=client.db('admin');
    const options=await db.command({getCmdLineOpts:1});
    assert.ok(options.argv.includes(replica)&&options.argv.includes('/data/db'));
    const hello=await db.command({hello:1});
    assert.ok(!hello.setName&&hello.isreplicaset===true);
    await db.command({replSetInitiate:{_id:replica,members:[{_id:0,host:'localhost:27017'}]}});
    const until=Date.now()+45000;
    while(Date.now()<until){
      const ready=await db.command({hello:1});
      if(ready.setName===replica&&ready.isWritablePrimary===true){
        assert.deepEqual(ready.hosts,['localhost:27017']);return uri+'&replicaSet='+replica;
      }
      await wait(300);
    }
    throw Error('No primary');
  }finally{await client.close();}
}
function clientFor(cli,dir,host) {
  assert.ok(['npipe:////./pipe/dockerDesktopLinuxEngine','npipe:////./pipe/docker_engine','unix:///var/run/docker.sock'].includes(host));
  const base=['--config',dir,'--host',host];
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE|PROGRAMFILES|PROGRAMFILES\(X86\))$/i.test(name)));
  const opts={windowsHide:true,cwd:dir,env:{...env,DOCKER_CONFIG:dir}};
  const call=(args,input,timeout=45000)=>spawnSync(cli,[...base,...args],{
    ...opts,input,timeout,encoding:'utf8',maxBuffer:16*1024*1024});
  call.stream=args=>spawn(cli,[...base,...args],{...opts,stdio:['pipe','pipe','ignore']});
  return call;
}
export async function withDatabase({linux,cli,mongoose,pull,stage},work){
  const nonce=randomBytes(10).toString('hex');
  const temp=mkdtempSync(join(tmpdir(),'WH346Docker-'));
  const owners=[];
  let call;
  const meta=key=>{
    const r=call(['container','inspect',key]);
    if(!success(r)){
      if(/no such (object|container)/i.test(r.stderr||''))return null;
      throw Error();
    }
    const a=JSON.parse(r.stdout);assert.equal(a.length,1);return a[0];
  };
  function launch(args,image,network){
    const name=args.find(s=>s.startsWith('--name=')).slice(7);
    owners.unshift(name);
    const r=call(args);assert.ok(success(r)&&containerID(r.stdout.trim()));
    const id=r.stdout.trim(),o=meta(id);inspectOwn(o,nonce,image,network);
    return id;
  }
  try{
    writeFileSync(join(temp,'config.json'),'{}',{flag:'wx'});
    stage('local Docker Desktop Linux engine');
    call=linux.findEngine(process.platform,host=>clientFor(cli,temp,host));
    stage('cached Step 338 Linux Node image');
    const node=linux.chooseImage(call,false);
    stage('official docker.io/library/mongo:8.0 image or one permitted pull');
    const mongo=mongoImage(call,pull);
    stage('disposable MongoDB container with temporary storage');
    const db=launch(argumentsFor(nonce,mongo,node),mongo,'none');
    stage('local Docker pipe to the isolated network namespace');
    const side=launch(argumentsFor(nonce,mongo,node,db),node,'container:'+db);
    console.log('PASS | isolated Docker network | no published Docker ports or project mounts');
    await loopback(call,side,async port=>{
      stage('initializing the disposable MongoDB 8.0 replica set');
      const uri=await primary(mongoose,port,nonce);
      const dbName='wh_test_call_'+nonce;
      try{
        await mongoose.connect(uri,{dbName,autoIndex:false,autoCreate:false,maxPoolSize:6,
          serverSelectionTimeoutMS:25000,connectTimeoutMS:12000,socketTimeoutMS:30000});
        assert.equal(mongoose.connection.name,dbName);
        console.log('PASS | new single-member replica set elected a primary | dedicated test database');
        await work();
      } finally {await mongoose.disconnect();}
    });
  }finally{
    let ok=true;
    for(const name of owners){
      try{
        const o=meta(name);
        if(!o)continue;
        assert.ok(o.Config.Labels?.['watthood.lab']===nonce&&containerID(o.Id)&&o.Name==='/'+name);
        call(['container','rm','--force','--volumes',o.Id]);
        for(let k=0;k<25&&meta(name);k++)await wait(200);
        assert.ok(!meta(name));
      }catch{ok=false;console.error('REVIEW | Docker cleanup incomplete for '+name);}
    }
    rmSync(temp,{recursive:true,force:true,maxRetries:5});
    if(!ok){stage('temporary Docker container cleanup');throw Error();}
    if(owners.length===2)console.log('CLEANUP | temporary containers removed');
  }
}
