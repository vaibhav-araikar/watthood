import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const web = 'https://app.example.test';
const admin = 'https://admin.example.test';
const blocked = 'https://untrusted.example.test';
const hex = bytes => randomBytes(bytes).toString('hex');

export function checkBundle(project, files) {
  assert.ok(['frontend','admin'].includes(project), 'Invalid client');
  const html = files.get('index.html')?.toString();
  assert.ok(html?.includes('id="root"'), 'Missing page root');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)];
  assert.equal(scripts.length,1,'Expected a single application script');
  const entry = scripts[0][1];
  assert.match(entry,/^\/assets\/index-[A-Za-z0-9_-]+\.js$/,'Unexpected script path');
  for (const [,url] of html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)) {
    assert.ok(/^\/(?!\/)[A-Za-z0-9_./-]+$/.test(url) && !url.includes('..') &&
      files.get(url.slice(1))?.length, 'Invalid or missing local asset');
  }
  const main = files.get(entry.slice(1));
  assert.ok(main.length <= 500000,'Main JavaScript exceeds 500 kB');
  const client = main.toString();
  if (project === 'frontend') {
    assert.ok(/baseURL\s*:\s*["'`]\/api\/v1["'`]/.test(client),'Customer API base must be /api/v1');
    assert.ok(client.includes('/login') && client.includes('/discover'),'Missing customer routes');
  } else {
    assert.ok(client.includes('/api/v1/admin/auth'),'Missing same-origin admin API');
    assert.ok(/name=["']robots["'][^>]*content=["']noindex,nofollow["']/.test(html),'Missing admin noindex');
  }
  const forbidden = /(?:\/auth-test|X-WattHood-(?:Settings|Audit|Analytics)|RECONCILIATION_WORKER_TEST_ENABLED|BOOKING_API_TEST_ENABLED|CHARGING_API_TEST_ENABLED|mongodb(?:\+srv)?:\/\/|BEGIN (?:RSA |EC )?PRIVATE KEY|JWT_ACCESS_SECRET|OTP_HASH_SECRET|ADMIN_TOTP_ENCRYPTION_KEY|https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/api(?:\/|\b))/i;
  for (const [path,bytes] of files) {
    assert.ok(!/(?:^|\/)(?:\.env(?:\.|$)|\.git(?:\/|$))|\.(?:map|key|pem|p12|pfx)$/i.test(path),'Private or debug file in client build');
    if (/\.(?:js|mjs|css|html|json|svg|txt)$/i.test(path)) {
      assert.ok(!forbidden.test(bytes.toString()),'Unexpected private, development or test marker in client build');
    }
  }
  return main.length;
}

async function build(root, project) {
  const dir = join(root,project);
  process.chdir(dir);
  for (const name of Object.keys(process.env)) if (name.startsWith('VITE_')) delete process.env[name];
  process.env.VITE_API_BASE_URL = '/api/v1';
  const require = createRequire(join(dir,'package.json'));
  const vite = await import(pathToFileURL(require.resolve('vite')).href);
  const outDir = join(dir,'dist');
  await vite.build({root:dir,mode:'production',envDir:false,logLevel:'warn',
    build:{outDir,emptyOutDir:false,sourcemap:false}});
  const files = new Map();
  for (const item of await readdir(outDir,{recursive:true,withFileTypes:true})) {
    assert.ok(!item.isSymbolicLink(),'Unexpected client asset link');
    if (item.isFile()) {
      const path = join(item.parentPath,item.name);
      files.set(path.slice(outDir.length+1).replaceAll('\\','/'),await readFile(path));
    }
  }
  const size = checkBundle(project,files);
  console.log('PASS: '+project+' production build, local assets and API checks ('+size+' entry bytes)');
}

export function checkHealth(reply, connected, validate) {
  assert.equal(reply.status,connected ? 200 : 503);
  assert.equal(validate(reply.data),true);
  assert.equal(reply.data.success,connected);
  assert.deepEqual(Object.keys(reply.data).sort(),['database','message','success','timestamp']);
}

export function checkOrigin(headers, expected) {
  assert.equal(headers.get('access-control-allow-origin'),expected);
  if (expected) assert.equal(headers.get('access-control-allow-credentials'),'true');
  assert.ok(headers.get('vary')?.split(',').some(v => v.trim().toLowerCase() === 'origin'));
}

export function checkClosed(reply) {
  assert.equal(reply.status,404,'Unexpected production route status');
  assert.equal(reply.data?.success,false);
  assert.deepEqual(Object.keys(reply.data).sort(),['message','success']);
  assert.ok(['Route not found','Not found'].includes(reply.data.message));
}

let stage = 'snapshot';
async function probe(root) {
  stage = 'test URI';
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri || '',/^mongodb(?:\+srv)?:\/\//,'Dedicated test URI required');
  delete process.env.WATTHOOD_TEST_MONGO_URI;
  stage = 'application import';
  const dir = join(root,'backend');
  process.chdir(dir);
  const require = createRequire(join(dir,'package.json'));
  const mongoose = require('mongoose');
  mongoose.set('autoCreate',false);
  mongoose.set('autoIndex',false);
  const { HEALTH_ROUTE, isHealthResponse } = await import(pathToFileURL(join(root,'shared/index.js')).href);
  assert.equal(HEALTH_ROUTE,'/api/v1/health');
  const name = 'wh_test_deploy_'+hex(8);
  Object.assign(process.env,{CORS_ORIGINS:web+','+admin,ADMIN_ORIGIN:admin,JWT_ACCESS_SECRET:hex(32),OTP_HASH_SECRET:hex(32)});
  const {default:app} = await import(pathToFileURL(join(dir,'src/app.js')).href);
  const server = app.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const base = 'http://127.0.0.1:'+server.address().port;
    async function request(path,origin,method='GET') {
      const res = await fetch(base+path,{method,headers:{Origin:origin},redirect:'error',signal:AbortSignal.timeout(8000)});
      assert.ok(!res.headers.has('set-cookie') && !res.headers.has('x-powered-by'));
      assert.equal(res.headers.get('x-content-type-options'),'nosniff');
      assert.match(res.headers.get('content-type') || '',/^application\/json\b/);
      return {status:res.status,headers:res.headers,data:await res.json()};
    }
    stage = 'initial health';
    checkHealth(await request(HEALTH_ROUTE,web),false,isHealthResponse);
    stage = 'replica set connection';
    await mongoose.connect(uri,{dbName:name,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000});
    const db = mongoose.connection.db;
    assert.equal(db.databaseName,name);
    const hello = await db.admin().command({hello:1});
    assert.ok(hello.setName && hello.isWritablePrimary,'Test replica set required');
    const empty = async () => assert.equal((await db.listCollections({},{nameOnly:true}).toArray()).length,0);
    await empty();
    stage = 'connected health and origin checks';
    for (const origin of [web,admin,blocked]) {
      const result = await request(HEALTH_ROUTE,origin);
      checkHealth(result,true,isHealthResponse);
      checkOrigin(result.headers,origin === blocked ? null : origin);
    }
    console.log('PASS: Connected health contract, security headers and credentialed origin policy');
    const paths = [
      ['POST','/auth/login'],['POST','/auth/register'],['GET','/discovery/nearby'],
      ['GET','/bookings'],['GET','/notifications'],['GET','/charging-sessions/'+hex(12)],
      ['POST','/admin/auth/login'],['GET','/admin/operations/overview']
    ];
    for (const [method,path] of paths) {
      stage = method+' '+path.split('/').slice(0,3).join('/');
      const reply = await request('/api/v1'+path,path.startsWith('/admin/') ? admin : web,method);
      checkClosed(reply);
    }
    console.log('PASS: Eight closed production endpoints, including both sign-in routes');
    await empty();
    stage = 'disconnect and health';
    await mongoose.disconnect();
    checkHealth(await request(HEALTH_ROUTE,web),false,isHealthResponse);
    console.log('PASS: Health changed from 503 to 200 to 503. No collections created.');
  } finally {
    server.close();
    server.closeAllConnections();
    await mongoose.disconnect();
  }
}

async function run() {
  const [action,folder] = process.argv.slice(2);
  const root = await realpath(folder);
  assert.equal(basename(root),'repo');
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(process.env.NODE_ENV,'production');
  for (const key of Object.keys(process.env)) {
    if (/^(?:MONGODB_|ADMIN_|OTP_|JWT_|RESEND_|EMAIL_|PASSWORD_RESET_|CHARGING_|BOOKING_)|_TEST_ENABLED$/.test(key)) delete process.env[key];
  }
  if (action === 'backend') return probe(root);
  assert.ok(action === 'frontend' || action === 'admin');
  assert.ok(!process.env.WATTHOOD_TEST_MONGO_URI,'Build must run before the URI prompt');
  return build(root,action);
}

if (import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)) {
  run().catch(error => {
    const area = process.argv[2];
    console.error('FAIL: Deployment preflight in '+area+' ('+error.name+').');
    if (area !== 'backend') console.error(error.message);
    else console.error('Check '+stage+'. Connection details withheld.');
    process.exitCode = 1;
  });
}
