import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname} from 'node:path';
import {readExample} from './stagingHosting.mjs';
import {privateSites,readMembers} from './stagingPackageHttps.mjs';
import {routingHosts,openRouting} from './stagingRouting.mjs';
import {certificate,client,check} from './verify-staging-routing.mjs';

let phase='isolated archive';
async function run() {
  assert.equal(process.argv.length,4);
  const work=await realpath(process.argv[2]);
  assert.equal(dirname(work),await realpath(tmpdir()));
  assert.match(basename(work),/^WH312-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,'production');
  const {frontend,adminFiles,id}=privateSites(await readMembers(work),process.argv[3],await readExample());
  console.log('PASS: Both private controls and file inventories matched. Paired build ID: '+id);
  phase='temporary TLS certificate (check Git OpenSSL)';
  const profile='package';
  const tls=certificate(profile);
  const hosts=routingHosts(profile);
  const maps=[frontend,adminFiles];
  const health='/api/v1/health';
  const seen=[];
  let status=503;
  // Only the synthetic health listener is used. Ignore the port in the plan.
  const fixture=createServer((req,res)=>{
    seen.push([req.method,req.url,req.headers.cookie,req.headers.authorization]);
    const success=status===200;
    res.writeHead(status,{'Content-Type':'application/json'});
    res.end(JSON.stringify({success,database:success?'connected':'disconnected',
      timestamp:new Date().toISOString(),message:success?'WattHood backend is running':'Database is unavailable'}));
  });
  let router;
  try {
    phase='loopback listeners';
    fixture.listen(0,'127.0.0.1');
    await once(fixture,'listening');
    router=await openRouting({...tls,profile,frontend,adminFiles,port:fixture.address().port});
    const get=client(router.port,tls.cert);
    phase='certificate names';
    await assert.rejects(get('app.example.test','/'),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
    for (const [i,host] of hosts.entries()) {
      const other=hosts[1-i];
      const files=maps[i];
      phase=host+' assets';
      for (const [file,data] of files) {
        const path=file==='index.html'?'/':'/'+file;
        const type={html:'text/html',js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'}[file.split('.').pop()];
        const result=await get(host,path);
        check(result,200,type);
        assert.ok(result.body.equals(data));
        assert.equal(result.headers['cache-control'],file.startsWith('assets/')?'public, max-age=31536000, immutable':'no-store');
        assert.match(result.headers['content-security-policy'],/frame-ancestors 'none'/);
      }
      const head=await get(host,'/',{method:'HEAD'});
      check(head,200,'text/html');
      assert.equal(head.body.length,0);
      phase=host+' private metadata and site separation';
      const opposite=other+':'+router.port;
      check(await get(host,'/',{headers:{Host:opposite}}),421,'application/json');
      check(await get(host,'/',{headers:{Origin:'https://'+opposite}}),403,'application/json');
      for (const file of maps[1-i].keys()) {
        if (!files.has(file)) check(await get(host,'/'+file),404,'application/json');
      }
      for (const path of ['/control/hosting.json','/control/release.json','/control/release.json?download=1',
        '/frontend/dist/index.html','/admin/dist/index.html','/release.json','/hosting.json',
        '/.env','/api/v1/bookings','/api/v1/health?extra=1','/assets/missing-abcdefgh.js']) {
        const result=await get(host,path);
        check(result,404,'application/json');
        assert.deepEqual(JSON.parse(result.body),{success:false,message:'Not found'});
      }
      for (const path of ['/api/v1/auth/login','/api/v1/admin/auth/login','/api/v1/auth/refresh',health]) {
        check(await get(host,path,{method:'POST'}),404,'application/json');
      }
      for (const path of ['/discover?radius=5','/bookings/'+'1'.repeat(24)+'/charging','/host/bookings/'+'1'.repeat(24)+'/charging']) {
        const page=await get(host,path);
        if (i===0) {
          check(page,200,'text/html');
          assert.ok(page.body.equals(frontend.get('index.html')));
        } else check(page,404,'application/json');
      }
      console.log('PASS: '+host+' served '+files.size+' matching files. Other site assets, controls and sign-in stayed closed.');
    }
    phase='health-only forwarding';
    assert.equal(seen.length,0);
    for (const current of [503,200,503]) {
      status=current;
      for (const host of hosts) {
        const reply=await get(host,health,{headers:{Cookie:'synthetic=1',Authorization:'Bearer synthetic'}});
        check(reply,current,'application/json');
        assert.equal(JSON.parse(reply.body).success,current===200);
      }
    }
    assert.equal(seen.length,6);
    for (const request of seen) assert.deepEqual(request,['GET',health,undefined,undefined]);
    console.log('PASS: Synthetic health 503 to 200 to 503 on both sites. No credentials forwarded.');
  } finally {
    const stops=[];
    if (router) stops.push(router.stop());
    if (fixture.listening) stops.push(new Promise(resolve=>{ fixture.close(resolve); fixture.closeAllConnections(); }));
    await Promise.all(stops);
  }
  console.log('PASS: Both loopback listeners closed.');
}
run().catch(()=>{
  console.error('FAIL: Package HTTPS check at '+phase+'. Release remains on hold.');
  process.exitCode=1;
});
