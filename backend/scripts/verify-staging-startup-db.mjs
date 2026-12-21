import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import mongoose from 'mongoose';
import {HEALTH_ROUTE,isHealthResponse} from '@watthood/shared';
import {connectHealthDatabase,listenForHealth} from '../src/config/stagingHealth.js';

const hex = bytes => randomBytes(bytes).toString('hex');
const dir = fileURLToPath(new URL('../',import.meta.url));
const uri = process.env.WATTHOOD_TEST_MONGO_URI;
delete process.env.WATTHOOD_TEST_MONGO_URI;
const fixed = {NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:'5000',
  STAGING_MONGODB_HOST:'stage.fixture.mongodb.net',MONGODB_DB_NAME:'watthood_staging',
  MONGODB_URI:'mongodb+srv://fake:fakeSecret@stage.fixture.mongodb.net/',
  JWT_ACCESS_SECRET:hex(32),OTP_HASH_SECRET:hex(32),
  CORS_ORIGINS:'https://app.example.test,https://admin.example.test',ADMIN_ORIGIN:'https://admin.example.test'};
const osEnv = {};
for (const key of ['SystemRoot','WINDIR','TEMP','TMP','PATH','HOME','USERPROFILE']) {
  if (process.env[key]) osEnv[key] = process.env[key];
}

// Intercept the first database call in a fresh process. No fixture host is contacted.
function checkEntry(patch, expected) {
  const result = spawnSync(process.execPath,['--input-type=module','-e',`
    import mongoose from 'mongoose';
    import {Server} from 'node:net';
    Server.prototype.listen = () => { console.log('UNEXPECTED_LISTEN'); process.exit(8); };
    mongoose.connect = async (uri, options) => {
      const pinned = options.dbName === 'watthood_staging' && options.tls === true &&
        options.autoIndex === false && options.autoCreate === false && uri === process.env.MONGODB_URI;
      console.log(pinned ? 'PINNED_CONNECT' : 'UNEXPECTED_CONNECT');
      throw new Error('syntheticConnectionFailure');
    };
    await import('./src/server.js');
  `],{cwd:dir,env:{...osEnv,...fixed,...patch},encoding:'utf8',timeout:30000});
  assert.equal(result.status,1);
  const output = result.stdout+result.stderr;
  for (const marker of ['fakeSecret',fixed.JWT_ACCESS_SECRET,fixed.OTP_HASH_SECRET,'syntheticConnectionFailure','UNEXPECTED_']) {
    assert.equal(output.includes(marker),false);
  }
  assert.equal(output.includes('PINNED_CONNECT'),expected);
  assert.ok(output.includes(expected ? 'Backend startup failed' : 'Invalid staging configuration'));
}

let step = 'isolated environment', listener;
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.ok(/^mongodb(\+srv)?:\/\//.test(uri || ''));
  step = 'server entry and configuration gates';
  // The unchanged development connector still selects its own local database.
  const local = spawnSync(process.execPath,['--input-type=module','-e',`
    import mongoose from 'mongoose';
    mongoose.connect = async (uri, options) => {
      if (options.dbName === 'watthood_dev') console.log('LOCAL_DB');
      throw new Error('simulated');
    };
    await import('./src/server.js');
  `],{cwd:dir,env:{...osEnv,NODE_ENV:'development',MONGODB_URI:'mongodb://127.0.0.1:27017/',
    JWT_ACCESS_SECRET:hex(32),OTP_HASH_SECRET:hex(32)},encoding:'utf8',timeout:30000});
  assert.equal(local.status,1);
  assert.ok(local.stdout.includes('LOCAL_DB'));
  console.log('PASS: Local development retained its connector and default database.');
  checkEntry({MONGODB_DB_NAME:'watthood_dev'},false);
  checkEntry({WATTHOOD_ENV:'production'},false);
  checkEntry({ADMIN_AUTH_ENABLED:'true'},false);
  checkEntry({},true);
  console.log('PASS: Invalid configuration stopped before connection. Staging entry required TLS and disabled index creation.');
  step = 'test-only database connection';
  // Real database exercise uses a disposable namespace, never the staging database.
  const name = 'wh_test_startup_'+hex(8);
  Object.assign(process.env,fixed);
  delete process.env.MONGODB_URI;
  const {default:app} = await import('../src/app.js');
  await connectHealthDatabase(uri,name,false);
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,name);
  const empty = async () => assert.equal((await db.listCollections({},{nameOnly:true}).toArray()).length,0);
  await empty();
  step = 'loopback health listener';
  listener = await listenForHealth(app,0);
  const base = 'http://127.0.0.1:'+listener.port;
  const request = (path,method='GET') => fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(5000)});
  const check = async expected => {
    const result = await request(HEALTH_ROUTE);
    assert.equal(result.status,expected);
    assert.equal(result.headers.get('cache-control'),'no-store');
    assert.ok(!result.headers.has('set-cookie'));
    const body = await result.json();
    assert.ok(isHealthResponse(body));
    assert.equal(body.success,expected === 200);
    assert.deepEqual(Object.keys(body).sort(),['database','message','success','timestamp']);
  };
  await check(200);
  for (const [path,method] of [[HEALTH_ROUTE,'POST'],[HEALTH_ROUTE+'?debug=true'],['/api/v1/auth/login','POST'],
    ['/api/v1/admin/auth/login','POST'],['/api/v1/bookings'],['/api/v1/admin/operations/overview']]) {
    const response = await request(path,method);
    assert.equal(response.status,404);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response.json(),{success:false,message:'Not found'});
  }
  await empty();
  console.log('PASS: Primary replica, isolated test namespace, health-only listener and no collections created.');
  step = 'database loss and shutdown';
  await mongoose.disconnect();
  await check(503);
  const stop = listener.stop();
  assert.equal(listener.stop(),stop);
  await stop;
  assert.equal(mongoose.connection.readyState,0);
  await assert.rejects(request(HEALTH_ROUTE));
  console.log('PASS: Database loss returned 503. Repeated shutdown closed the listener safely.');
} catch (error) {
  console.error('FAIL: Staging verification at '+step+' ('+error.name+'). Connection details withheld.');
  process.exitCode = 1;
} finally {
  try {
    await listener?.stop();
    await mongoose.disconnect();
  } catch {
    console.error('FAIL: Staging verification cleanup');
    process.exitCode = 1;
  }
}
