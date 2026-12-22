import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readExample,hostingPlan,inventory,releaseRecord} from './stagingHosting.mjs';

const sample=await readExample();
const revision='1'.repeat(40);
function reject(change) {
  assert.throws(()=>hostingPlan({...sample,...change}));
}
function files(admin=false) {
  const js=admin?'fetch("/api/v1/admin/auth/login")':'const api={baseURL:"/api/v1"},routes=["/login","/discover"]';
  const entry='assets/index-AbCdE123.js';
  return new Map([
    ['index.html',Buffer.from('<meta name="robots" content="noindex,nofollow"><div id="root"></div><script src="/'+entry+'"></script>')],
    [entry,Buffer.from(js)],['assets/lazy-01234567.js',Buffer.from('export default 1')]
  ]);
}

test('Reproduce a held private plan with two separate origins and document roots',()=>{
  const plan=hostingPlan(sample);
  assert.equal(plan.release,'HOLD');
  assert.equal(plan.env.CORS_ORIGINS,sample.customer+','+sample.admin);
  assert.equal(plan.env.ADMIN_ORIGIN,sample.admin);
  assert.deepEqual(plan.sites.map(site=>site.root),['frontend/dist','admin/dist']);
  assert.deepEqual(hostingPlan(sample),plan);
  for (const name of sample.runtimeReferences) assert.ok(!Object.hasOwn(plan.env,name));
  assert.ok(!JSON.stringify(plan).includes('mongodb+srv'));
});
test('Reject production activation, public ingress, extra switches and missing rollback',()=>{
  for (const change of [{publish:true},{access:'public'},{mode:'production'},{tlsPort:80},
    {version:2},{enableSignIn:true},{rollback:null}]) reject(change);
});
test('Require distinct reserved HTTPS examples without credentials, custom ports or paths',()=>{
  for (const admin of [sample.customer,'https://admin.example.com','http://admin.stage.example.test',
    sample.admin+'/','https://u:p@admin.stage.example.test',sample.admin+':443',null]) reject({admin});
});
test('Reject every upstream except loopback GET health on an explicit application port',()=>{
  for (const override of [{address:'0.0.0.0'},{path:'/api/v1/auth/login'},{port:443},{port:65536},
    {port:'5000'},{method:'POST'},{forwardCookies:true}]) reject({backend:{...sample.backend,...override}});
});
test('Keep Atlas TLS, database name and explicit index provisioning intact',()=>{
  for (const change of [{name:'watthood_dev'},{name:'test'},{tls:false},{autoCreate:true},{autoIndex:true}]) {
    reject({database:{...sample.database,...change}});
  }
});
test('Reject secret values, missing references and unsolicited fields without echoing them',()=>{
  const secret='do-not-report-me';
  for (const change of [{runtimeReferences:[]},{runtimeReferences:[secret]},
    {MONGODB_URI:secret},{database:{...sample.database,uri:secret}},{customer:secret}]) {
    assert.throws(()=>hostingPlan({...sample,...change}),error=>!error.message.includes(secret));
  }
});
test('The planning CLI has no write mode and does not log its arguments',()=>{
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('stagingHosting.mjs',import.meta.url)),
    '--apply','do-not-report-me'],{encoding:'utf8',timeout:15000});
  assert.equal(result.status,1);
  assert.equal(result.stdout,'');
  assert.ok(!result.stderr.includes('do-not-report-me'));
});
test('Keep a stable inventory even if filesystem order changes',()=>{
  const a=files(),b=new Map([...a].reverse());
  assert.deepEqual(inventory('frontend',a),inventory('frontend',b));
});
test('Reject files outside the served asset set and case-insensitive collisions',()=>{
  for (const name of ['.env','extra.txt','assets/a.js.map','../outside.js','assets/lazy-01234567.js?x',
    'assets/LAZY-01234567.js','assets/index.html','nested/asset.js']) {
    assert.throws(()=>inventory('frontend',files().set(name,Buffer.from('x'))));
  }
  assert.throws(()=>inventory('admin',files(true).set('favicon.svg',Buffer.from('x'))));
});
test('Refuse swapped customer and admin output, absent chunks and invalid revisions',()=>{
  assert.throws(()=>releaseRecord(revision,sample,files(true),files()));
  const missing=files();
  missing.delete('assets/index-AbCdE123.js');
  assert.throws(()=>releaseRecord(revision,sample,missing,files(true)));
  assert.throws(()=>releaseRecord('HEAD',sample,files(),files(true)));
});
test('Bind the paired ID to the plan, both builds, lazy chunks and the source revision',()=>{
  const record=(a,b,c,d)=>releaseRecord(a,b,c,d).id;
  const id=record(revision,sample,files(),files(true));
  const edited=admin=>files(admin).set('assets/lazy-01234567.js',Buffer.from('export default 2'));
  assert.match(id,/^[a-f0-9]{64}$/);
  assert.notEqual(id,record('2'.repeat(40),sample,files(),files(true)));
  assert.notEqual(id,record(revision,{...sample,backend:{...sample.backend,port:5100}},files(),files(true)));
  assert.notEqual(id,record(revision,sample,edited(false),files(true)));
  assert.notEqual(id,record(revision,sample,files(),edited(true)));
});
