import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {readdir,readFile,realpath} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {request} from 'node:https';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {admin,customer,openRouting,routingHosts} from './stagingRouting.mjs';
import {checkBundle} from './deploymentPreflight.mjs';

export function certificate(profile='local') {
  const [appName,adminName]=routingHosts(profile);
  let executable='openssl';
  if (process.platform === 'win32') {
    const result=spawnSync('git',['--exec-path'],{encoding:'utf8'});
    if (result.status === 0) {
      const root=resolve(result.stdout.trim(),'../../..');
      const bundled=['usr/bin','mingw64/bin','mingw32/bin'].map(dir=>join(root,dir,'openssl.exe'));
      executable=bundled.find(path=>existsSync(path)) ?? 'openssl.exe';
    }
  }
  // Keep both PEM blocks in memory and trust this certificate only in the test client.
  const args=['req','-config','-','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN='+appName,'-addext','subjectAltName=DNS:'+appName+',DNS:'+adminName,'-keyout','-','-out','-'];
  const result=spawnSync(executable,args,{input:'[req]\ndistinguished_name=dn\n[dn]\n',encoding:'utf8',timeout:20000});
  const key=result.stdout?.match(/-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/)?.[0];
  const cert=result.stdout?.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0];
  if (result.status !== 0 || !key || !cert) throw new Error('certificate generation');
  return {key,cert};
}

export async function bundle(root,project) {
  const dir=join(root,project,'dist');
  const files=new Map();
  for (const entry of await readdir(dir,{recursive:true,withFileTypes:true})) {
    assert.ok(!entry.isSymbolicLink());
    if (!entry.isFile()) continue;
    const path=join(entry.parentPath,entry.name);
    files.set(path.slice(dir.length+1).replaceAll('\\','/'),await readFile(path));
  }
  checkBundle(project,files);
  return files;
}

export function client(port,ca) {
  return (host,path,{method='GET',headers={}}={}) => new Promise((resolve,reject) => {
    const req=request({hostname:'127.0.0.1',port,servername:host,ca,rejectUnauthorized:true,agent:false,
      method,path,headers:{Host:host+':'+port,...headers},signal:AbortSignal.timeout(8000)},res=>{
      const chunks=[];
      res.on('error',reject);
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
    });
    req.on('error',reject);
    req.end();
  });
}

export function check(reply,status,type) {
  assert.equal(reply.status,status);
  assert.ok(reply.headers['content-type'].startsWith(type));
  assert.equal(reply.headers['x-content-type-options'],'nosniff');
  assert.equal(reply.headers['x-robots-tag'],'noindex, nofollow');
  assert.equal(reply.headers['referrer-policy'],'no-referrer');
  assert.equal(reply.headers['set-cookie'],undefined);
  assert.equal(reply.headers['access-control-allow-origin'],undefined);
  assert.equal(reply.headers.location,undefined);
  if (type==='text/html' || type==='application/json') assert.equal(reply.headers['cache-control'],'no-store');
}

let phase='isolated snapshot';
async function run() {
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  assert.equal(basename(root),'repo');
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,'production');
  for (const name of ['WATTHOOD_ENV','WATTHOOD_STAGING_MIGRATION','MONGODB_URI','WATTHOOD_TEST_MONGO_URI']) {
    assert.equal(process.env[name],undefined);
  }
  phase='test certificate generation (check OpenSSL in Git for Windows or on PATH)';
  const tls=certificate();
  phase='isolated client builds';
  const frontend=await bundle(root,'frontend');
  const adminFiles=await bundle(root,'admin');
  assert.ok(!frontend.get('index.html').equals(adminFiles.get('index.html')));
  phase='starting loopback health listener';
  for (const name of Object.keys(process.env)) {
    if (/^(?:ADMIN_|OTP_|JWT_|RESEND_|EMAIL_|PASSWORD_RESET_|CHARGING_|BOOKING_|MONGODB_)|_TEST_ENABLED$/.test(name)) delete process.env[name];
  }
  process.env.JWT_ACCESS_SECRET=randomBytes(32).toString('hex');
  process.env.OTP_HASH_SECRET=randomBytes(32).toString('hex');
  const {default:app}=await import('../backend/src/app.js');
  const {listenForHealth}=await import('../backend/src/config/stagingHealth.js');
  const listener=await listenForHealth(app,0);
  let router,fixture;
  try {
    phase='HTTPS listener';
    router=await openRouting({...tls,frontend,adminFiles,port:listener.port});
    const get=client(router.port,tls.cert);
    phase='TLS hostname validation';
    await assert.rejects(get('unknown.example.test','/'),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
    for (const [host,files,other] of [[customer,frontend,adminFiles],[admin,adminFiles,frontend]]) {
      phase=host+' page and asset routing';
      const page=await get(host,'/');
      check(page,200,'text/html');
      assert.ok(page.body.equals(files.get('index.html')));
      assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
      for (const [file,bytes] of files) {
        if (file==='index.html') continue;
        const result=await get(host,'/'+file);
        check(result,200,file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.woff2')?'font/woff2':'image/svg+xml');
        assert.ok(result.body.equals(bytes));
        if (file.startsWith('assets/')) assert.match(result.headers['cache-control'],/immutable/);
      }
      const outside=[...other.keys()].find(key=>key.endsWith('.js') && !files.has(key));
      assert.ok(outside);
      check(await get(host,'/'+outside),404,'application/json');
      const head=await get(host,'/',{method:'HEAD'});
      check(head,200,'text/html');
      assert.equal(head.body.length,0);
      phase=host+' closed routes and authority checks';
      for (const path of ['/api/v1/health?extra=1','/api/v1/admin/operations/overview','/api/v1/bookings',
        '/api/v1/discovery/nearby','/auth-test','/assets/missing-abcdefgh.js','/assets/../index.html',
        '/.env','/src/main.jsx','/api%2fv1/health']) check(await get(host,path),404,'application/json');
      for (const path of ['/api/v1/admin/auth/login','/api/v1/auth/login','/api/v1/health']) {
        check(await get(host,path,{method:'POST'}),404,'application/json');
      }
      const opposite=host===customer?admin:customer;
      check(await get(host,'/',{headers:{Host:opposite+':'+router.port}}),421,'application/json');
      check(await get(host,'/api/v1/health',{headers:{Origin:'https://'+opposite+':'+router.port}}),403,'application/json');
      phase='health through the disconnected application';
      const down=await get(host,'/api/v1/health');
      check(down,503,'application/json');
      assert.equal(JSON.parse(down.body).database,'disconnected');
      console.log('PASS: '+host+' verified '+(files.size-1)+' assets, isolated HTML, closed APIs and real disconnected health.');
    }
    phase='deep link checks';
    for (const path of ['/login','/account/security','/reset-password?token=example','/discover',
      '/bookings/0123456789abcdef01234567/charging','/host/bookings/0123456789abcdef01234567/charging']) {
      const page=await get(customer,path);
      check(page,200,'text/html');
      assert.ok(page.body.equals(frontend.get('index.html')));
      check(await get(admin,path),404,'application/json');
    }
    console.log('PASS: Verified TLS names, Host and Origin isolation, customer deep links and admin root.');
    await router.stop();
    router=null;
    phase='simulated healthy and malformed upstream responses';
    const ok={success:true,database:'connected',timestamp:new Date().toISOString(),message:'WattHood backend is running'};
    const replies=[[200,ok,{}],[302,ok,{Location:'/login'}],[200,{...ok,private:'hidden'},{}],
      [200,ok,{'Set-Cookie':'example=hidden'}],[200,'x'.repeat(3000),{}]];
    const seen=[];
    fixture=createServer((req,res)=>{
      seen.push([req.method,req.url,req.headers.cookie,req.headers.authorization,req.headers['x-forwarded-host']]);
      const [status,body,headers]=replies.shift() ?? [500,{},{}];
      res.writeHead(status,{'Content-Type':'application/json',...headers});
      res.end(JSON.stringify(body));
    });
    fixture.listen(0,'127.0.0.1');
    await once(fixture,'listening');
    router=await openRouting({...tls,frontend,adminFiles,port:fixture.address().port});
    const probe=client(router.port,tls.cert);
    check(await probe(admin,'/api/v1/admin/auth/login'),404,'application/json');
    assert.equal(seen.length,0);
    for (const status of [200,502,502,502,502]) {
      const result=await probe(customer,'/api/v1/health',{headers:{
        Cookie:'example=test',Authorization:'Bearer test','X-Forwarded-Host':admin}});
      check(result,status,'application/json');
      assert.deepEqual(JSON.parse(result.body),status===200?ok:{success:false,message:'Health unavailable'});
    }
    assert.equal(seen.length,5);
    for (const entry of seen) assert.deepEqual(entry,['GET','/api/v1/health',undefined,undefined,undefined]);
    console.log('PASS: Synthetic 200, stripped credentials, blocked redirects, private fields, cookies and oversized replies.');
  } finally {
    const stops=[listener.stop()];
    if (router) stops.push(router.stop());
    if (fixture?.listening) stops.push(new Promise(resolve=>{
      fixture.close(resolve);
      fixture.closeAllConnections();
    }));
    await Promise.all(stops);
  }
}
if (import.meta.main) run().catch(error=>{
  console.error('FAIL: Routing verification at '+phase+' ('+error.name+').');
  process.exitCode=1;
});
