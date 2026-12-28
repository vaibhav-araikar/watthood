import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {checkMongo,mongoTag,mongoImage,argumentsFor,inspectOwn} from './callLabDatabase.mjs';
import {options,prepare,checkPublic,requester,reservation} from './callLab.mjs';
import {pages,localHeaders,until} from './callLabBrowser.mjs';

const id='1'.repeat(64),hash='sha256:'+id,nonce='7'.repeat(20);
const meta=()=>({Os:'linux',Id:hash,RepoTags:['mongo:8.0'],RepoDigests:['mongo@'+hash],
  Config:{Env:['MONGO_VERSION=8.0.10']}});
const ready=()=>({status:0,stdout:JSON.stringify([meta()])});
const absent={status:1,stderr:'No such image: mongo:8.0'};
test('only the two explicit test modes are accepted',()=>{
  assert.equal(options(['--verify']),false);
  assert.equal(options(['--verify-pull-if-missing']),true);
  for(const args of [[],['--pull'],['--verify','production'],['--db']])assert.throws(()=>options(args));
});
test('environment is rebuilt without provider settings, URIs, proxies or inherited secrets',()=>{
  const env={Path:'safe',WATTHOOD_ENV:'live',MONGODB_URI:'bad',AWS_PROFILE:'bad',HTTP_PROXY:'bad',
    DOCKER_HOST:'bad',NODE_OPTIONS:'bad',JWT_ACCESS_SECRET:'bad',WATTHOOD_TEST_MONGO_URI:'bad'};
  prepare(env);
  assert.ok(!Object.values(env).includes('bad'));
  assert.equal(env.Path,'safe');assert.match(env.JWT_ACCESS_SECRET,/^[a-f0-9]{64}$/);
  assert.notEqual(env.CHARGING_AUTH_TEST_KEY,env.JWT_ACCESS_SECRET);
});
test('official Linux MongoDB 8.0 metadata is required',()=>{
  assert.ok(checkMongo(meta()));
  for(const patch of [{Os:'windows'},{Id:'latest'},{RepoTags:['mongo:8.1']},
    {RepoDigests:[]},{RepoTags:['other/mongo:8.0']},{RepoDigests:['evil/mongo@'+hash]},
    {Config:{Env:['MONGO_VERSION=7.0.0']}},{Config:{Env:['MONGO_VERSION=8.0.1','LD_PRELOAD=x']}}])
    assert.ok(!checkMongo({...meta(),...patch}));
});
test('compatible image never causes a pull',()=>{
  const calls=[];
  assert.equal(mongoImage(a=>{calls.push(a);return ready();},true),hash);
  assert.deepEqual(calls,[['image','inspect',mongoTag]]);
});
test('absent image permits only one named pull and a fresh inspection',()=>{
  const calls=[];
  const result=mongoImage(a=>{calls.push(a);return calls.length===1?absent:ready();},true);
  assert.equal(result,hash);assert.deepEqual(calls,[['image','inspect',mongoTag],
    ['image','pull','--quiet',mongoTag],['image','inspect',mongoTag]]);
});
test('no download on a daemon error, unapproved pull or incompatible image',()=>{
  for(const [response,allow] of [[absent,false],[{status:1,stderr:'access denied'},true],
    [{status:0,stdout:'[{}]'},true]]){
    let count=0;assert.throws(()=>mongoImage(()=>{count++;return response;},allow));assert.equal(count,1);
  }
});
test('MongoDB launch has no published ports, mounts from the host or external networking',()=>{
  const args=argumentsFor(nonce,hash,hash);
  for(const value of ['--network=none','--read-only','--user=999:999','--cap-drop=ALL','--pull=never',
    '--rm','--security-opt=no-new-privileges=true','--bind_ip','127.0.0.1','wh346_'+nonce])
    assert.ok(args.includes(value));
  assert.ok(args.some(a=>a.startsWith('--tmpfs=/data/db:')));
  assert.ok(!args.some(a=>/^(?:--mount|--volume|--publish|-v$|-p$|--privileged)/.test(a)));
});
test('the pipe is tied to a full container ID and a pinned local image',()=>{
  const args=argumentsFor(nonce,hash,hash,id);
  assert.ok(args.includes('--network=container:'+id)&&args.includes('--user=1000:1000'));
  assert.throws(()=>argumentsFor(nonce,hash,hash,'host'));
  assert.throws(()=>argumentsFor(nonce,hash,'node:latest',id));
  assert.throws(()=>argumentsFor('known',hash,hash,id));
});
test('runtime inspection checks ownership and isolation before any connection',()=>{
  const o={Id:id,Config:{Labels:{'watthood.lab':nonce},User:'999:999'},Image:hash,State:{Running:true},
    Mounts:[],HostConfig:{NetworkMode:'none',ReadonlyRootfs:true,CapDrop:['ALL'],Tmpfs:{'/data/db':'rw',
    '/data/configdb':'rw','/tmp':'rw'},SecurityOpt:['no-new-privileges=true']}};
  const inspect=v=>inspectOwn(v,nonce,hash,'none');inspect(o);
  for(const change of [{Config:{Labels:{}}},{Mounts:[{Type:'bind'}]},{Image:'other'},{State:{Running:false}}])
    assert.throws(()=>inspect({...o,...change}));
  for(const change of [{NetworkMode:'host'},{CapDrop:[]},{ReadonlyRootfs:false},{PublishAllPorts:true},
    {Tmpfs:{}},{PortBindings:{'27017/tcp':[]}}])assert.throws(()=>inspect({...o,HostConfig:{...o.HostConfig,...change}}));
});
test('fixture uses half-hour boundaries and independent booking keys',()=>{
  const t=Date.now(),a=reservation(t,3600000,'a','b'),b=reservation(t,3600000,'a','b');
  assert.equal(Date.parse(a.startsAt)%1800000,0);
  assert.equal(Date.parse(a.endsAt)-Date.parse(a.startsAt),1800000);
  assert.ok(Date.parse(a.startsAt)>=t+3600000);assert.notEqual(a.idempotencyKey,b.idempotencyKey);
});
test('response checks reject test identities, contacts and premature locations',()=>{
  for(const data of [{phone:'x'},{nested:{email:'x'}},{value:'9000000001'},{privateContact:{}},
    {coordinates:[0,0]},{address:{}},{url:'tel:x'}])assert.throws(()=>checkPublic(data));
  checkPublic({address:{},location:{}},true);assert.throws(()=>checkPublic({email:'x'},true));
});
test('origin and host validation enforce loopback only',()=>{
  for(const url of ['https://example.test','http://localhost:17','http://127.0.0.1:0','http://127.0.0.1:123/a'])
    assert.throws(()=>requester(url));
  function probe(host,origin,remoteAddress='127.0.0.1'){
    let status;
    localHeaders(1234,{socket:{remoteAddress},headers:{host,origin}},
      {sendStatus:s=>{status=s;},set:headers=>assert.match(headers['Permissions-Policy'],/microphone=\(\)/)},()=>{status=200;});
    return status;
  }
  const local='127.0.0.1:1234';
  assert.equal(probe(local,'http://'+local),200);
  assert.equal(probe(local,'https://example.test'),403);
  assert.equal(probe('example.test'),403);assert.equal(probe(local,undefined,'192.0.2.1'),403);
});
test('browser assets are explicit and the test origin has no native capture fallback',()=>{
  const f=pages(process.cwd());
  assert.ok(f.has('/voiceCapture.js?url&no-inline')&&f.has('/bookingCall.css'));
  assert.ok(!f.has('/.env')&&!f.has('/api/v1')&&!f.has('/package.json'));
  assert.match(f.get('/client.js').text,/createMediaStreamDestination/);
  assert.doesNotMatch(f.get('/client.js').text,/navigator\.mediaDevices\.getUserMedia\(/);
  assert.doesNotMatch(f.get('/booking.service.js').text,/import\.meta\.env/);
});
test('all served JS modules parse, including the exact browser transport adapter',()=>{
  for(const [name,{type,text}] of pages(process.cwd()))if(type==='text/javascript'){
    const r=spawnSync(process.execPath,['--input-type=module','--check'],{input:text,encoding:'utf8'});
    assert.equal(r.status,0,name);
  }
});
test('loopback request helper enforces status, shape, no-store and frame size',async()=>{
  const id='a'.repeat(24),actor={token:'generated',tab:randomUUID()};
  const s=createServer((req,res)=>{
    if(req.url.endsWith('/audio')){res.writeHead(200,{'Cache-Control':'private, no-store','Content-Type':'application/octet-stream'});res.end('short');return;}
    if(req.url.endsWith('/contact'))res.setHeader('Cache-Control','no-store');
    res.end(JSON.stringify({success:true,data:{ok:true}}));
  });
  s.listen(0,'127.0.0.1');await once(s,'listening');
  try{
    const call=requester('http://127.0.0.1:'+s.address().port);
    assert.ok((await call(actor,'/'+id+'/contact')).ok);
    await assert.rejects(call(actor,'/'+id+'/contact',401));
    await assert.rejects(call(actor,'/'+id+'/location'));
    await assert.rejects(call(actor,'/'+id+'/contact/audio',200,Buffer.alloc(12800),{callId:randomUUID()}));
    await assert.rejects(call(actor,'/../other'));
  }finally{const closed=once(s,'close');s.close();s.closeAllConnections();await closed;}
});
test('bounded polling never treats a timeout as success',async()=>{
  await until(()=>true);
  await assert.rejects(until(()=>false,1));
});
