import mongoose from 'mongoose';
import {connectHealthDatabase,HealthConnectionError} from '../src/config/stagingHealth.js';
import {openFixture,restoreFixture,fixtureDiagnostic,assertSlotConflict,newMigrationName,isMigrationName} from '../scripts/stagingFixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkConnection,migrationPlan,migrationRequest,rehearseMigration,safeFailure}
  from '../scripts/stagingMigration.mjs';
import {indexPlan} from '../src/config/stagingIndexes.js';

const config = {
  NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:'5000',
  STAGING_MONGODB_HOST:'stage.fixture.mongodb.net',MONGODB_DB_NAME:'watthood_staging',
  MONGODB_URI:'mongodb+srv://fake:fakeSecret@stage.fixture.mongodb.net/',
  JWT_ACCESS_SECRET:'0123456789abcdef'.repeat(4),OTP_HASH_SECRET:'fedcba9876543210'.repeat(4),
  CORS_ORIGINS:'https://app.example.test,https://admin.example.test',ADMIN_ORIGIN:'https://admin.example.test'
};
const confirmed = {...config,WATTHOOD_STAGING_MIGRATION:'create-missing-collections'};
const id = 'a'.repeat(64);
const target = {...migrationRequest(config,[]),setName:'testFixture'};
const plan = indexPlan();
function inventory(status = 'absent') {
  return {collections:23,indexes:52,rows:Object.keys(plan).map(name => ({name,status}))};
}

test('Default to a dry run and require separate opt-in for writes',() => {
  assert.equal(migrationRequest(config,[]).approval,null);
  assert.deepEqual(migrationRequest(config,[]),migrationRequest(config,['--dry-run']));
  assert.throws(() => migrationRequest(confirmed,[]),/Remove/);
  assert.throws(() => migrationRequest(config,['--apply',id]),/confirmation/);
  assert.equal(migrationRequest(confirmed,['--apply',id]).approval,id);
});
test('Deny malformed approvals, implicit switches and extra arguments',() => {
  for (const args of [['--apply'],['--force'],['--apply',id.toUpperCase()],['--apply',id+'0'],
    ['--apply',id.slice(1)],['--apply',id,'--dry-run'],['--dry-run','--apply',id],['--apply',id+'\n']]) {
    assert.throws(() => migrationRequest(confirmed,args));
  }
  for (const flag of ['1','true','yes','create-missing-collections ']) {
    assert.throws(() => migrationRequest({...config,WATTHOOD_STAGING_MIGRATION:flag},['--apply',id]));
  }
});
test('Require the existing staging policy before every mode',() => {
  for (const update of [{NODE_ENV:'development',WATTHOOD_ENV:undefined},{WATTHOOD_ENV:'production'},
    {MONGODB_DB_NAME:'watthood_dev'},{MONGODB_DB_NAME:'watthood_production'},
    {ADMIN_AUTH_ENABLED:'true'},{WATTHOOD_TEST_MONGO_URI:'private'},{STAGING_MONGODB_HOST:'wrong.mongodb.net'}]) {
    assert.throws(() => migrationRequest({...config,...update},[]));
    assert.throws(() => migrationRequest({...confirmed,...update},['--apply',id]));
  }
});
test('Require TLS and the exact connected SRV host and database',() => {
  const connection = (databaseName,tls,srvHost) => ({databaseName,client:{options:{tls,srvHost}}});
  checkConnection(connection(target.dbName,true,target.host),target);
  for (const db of [connection('other',true,target.host),connection(target.dbName,false,target.host),
    connection(target.dbName,true,'other.mongodb.net'),connection(target.dbName,true,undefined)]) {
    assert.throws(() => checkConnection(db,target),/target/);
  }
});
test('The test entry rejects staging, development and disconnected targets',async () => {
  for (const name of ['watthood_staging','watthood_dev','wh_test_mig_'+'0'.repeat(24)]) {
    await assert.rejects(rehearseMigration(name,['--apply',id]),/disposable/);
  }
});
test('Plan every absent collection including the one with only its primary index',() => {
  const report = inventory();
  const result = migrationPlan(report,target);
  assert.equal(result.status,'planned');
  assert.equal(result.create.length,23);
  assert.equal(result.create.reduce((n,item) => n+item.indexes,0),52);
  assert.equal(result.create.find(item => item.name === 'chargingAuthorizations').indexes,0);
  assert.deepEqual(report,inventory());
});
test('Bind the ID to host, database, replica set and missing collection set',() => {
  const report = inventory();
  const current = migrationPlan(report,target).planId;
  assert.match(current,/^[a-f0-9]{64}$/);
  assert.equal(migrationPlan(inventory(),target).planId,current);
  for (const key of ['host','setName','dbName']) {
    assert.notEqual(migrationPlan(report,{...target,[key]:'changed'}).planId,current);
  }
  report.rows[1].status = 'ready';
  assert.notEqual(migrationPlan(report,target).planId,current);
});
test('Do not print host, URI, replica identity, index fields or untrusted metadata',() => {
  const report = inventory();
  report.rows[0].raw = config.MONGODB_URI;
  const value = JSON.stringify(migrationPlan(report,target));
  for (const privateValue of [target.host,target.setName,target.dbName,'fakeSecret','tokenHash','expiresAt']) {
    assert.ok(!value.includes(privateValue));
  }
});
test('Hold the entire batch for incomplete, conflicting or unsupported existing collections',() => {
  for (const status of ['incomplete','review','unsupported','unrecognized']) {
    const report = inventory();
    report.rows.at(-1).status = status;
    assert.deepEqual(migrationPlan(report,target),{status:'blocked',blocked:['vehicles']});
  }
});
test('Reject missing, substituted and duplicate rows in the inspection result',() => {
  const report = inventory();
  assert.throws(() => migrationPlan({...report,indexes:51},target));
  assert.throws(() => migrationPlan({...report,rows:report.rows.slice(1)},target));
  report.rows[0].name = 'foreign';
  assert.throws(() => migrationPlan(report,target));
  report.rows[0] = report.rows[1];
  assert.throws(() => migrationPlan(report,target));
});
test('Ready databases receive no new approval or operations',() => {
  assert.deepEqual(migrationPlan(inventory('ready'),target),{status:'ready',create:[]});
});
test('Redact arbitrary driver error messages and string codes',() => {
  assert.equal(safeFailure(Object.assign(new Error(config.MONGODB_URI),{code:13})),'Operation failed (code 13)');
  assert.equal(safeFailure({message:config.MONGODB_URI,code:'private'}),'Operation failed');
});

// Exercise the real CLI in fresh processes. Replace the connector before importing the entry.
const cwd = fileURLToPath(new URL('../',import.meta.url));
function runCli(settings,args) {
  const env = {...settings};
  for (const key of ['SystemRoot','WINDIR','TEMP','TMP','PATH','HOME','USERPROFILE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const result = spawnSync(process.execPath,['--input-type=module','-e',`
    import mongoose from 'mongoose';
    process.argv = ['node','migration',...${JSON.stringify(args)}];
    mongoose.connect = async (uri,opts) => {
      console.error('MOCK_CONNECT');
      if (!opts.tls || opts.autoCreate !== false || opts.autoIndex !== false ||
          opts.dbName !== 'watthood_staging') throw new Error('invalid connector');
      const db = {databaseName:opts.dbName,client:{options:{tls:true,srvHost:process.env.STAGING_MONGODB_HOST}},
        command:async()=>({ok:1}),admin:()=>({command:async()=>({isWritablePrimary:true,setName:'testFixture'})}),
        listCollections:()=>({toArray:async()=>[]})};
      Object.defineProperty(mongoose.connection,'db',{value:db});
    };
    mongoose.disconnect = async () => {};
    await import('./scripts/migrate-staging-indexes.mjs');
  `],{cwd,env,encoding:'utf8',timeout:30000});
  assert.ifError(result.error);
  for (const secret of ['fakeSecret',config.JWT_ACCESS_SECRET,target.host,target.setName]) {
    assert.ok(!(result.stdout+result.stderr).includes(secret));
  }
  return result;
}
test('An unconfirmed CLI write is denied before connecting',() => {
  const result = runCli(config,['--apply',id]);
  assert.equal(result.status,1);
  assert.equal(result.stdout,'');
  assert.doesNotMatch(result.stderr,/MOCK_CONNECT/);
  assert.match(result.stderr,/confirmation required/);
});
test('CLI preview validates real application models and returns only the planned additions',() => {
  const result = runCli(config,[]);
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stderr,/MOCK_CONNECT/);
  assert.deepEqual(JSON.parse(result.stdout),{mode:'dry-run',...migrationPlan(inventory(),target)});
});

function reconnectCase() {
  const name = 'wh_test_index_'+'a'.repeat(24);
  return {name,owned:true,env:{NODE_ENV:'test'},connection:{readyState:0}};
}
test('Refuse reconnects for unowned, live, unrecognized or connected databases',async () => {
  let calls = 0;
  for (const change of [{owned:false},{name:'watthood_staging'},{name:'wh_test_index_bad'},
    {env:{NODE_ENV:'production'}},{env:{NODE_ENV:'test',WATTHOOD_ENV:'staging'}},
    {connection:{readyState:1}}]) {
    await assert.rejects(restoreFixture({...reconnectCase(),...change,connect:async () => { calls++; }}));
  }
  assert.equal(calls,0);
});
test('Require a connected test fixture with the original database name',async () => {
  const input = reconnectCase();
  let calls = 0;
  await assert.rejects(restoreFixture({...input,connect:async () => {
    calls++;
    input.connection.readyState=1;
    input.connection.db={databaseName:'watthood_staging'};
  }}));
  assert.equal(calls,1);
});
test('Do not retry unrelated exceptions or connection attempts with an open handle',async () => {
  for (const reconnecting of [true,false]) {
    const input = reconnectCase();
    let calls = 0;
    await assert.rejects(restoreFixture({...input,connect:async () => {
      calls++;
      if (reconnecting) input.connection.readyState=2;
      throw reconnecting ? new HealthConnectionError('connect','network unavailable',true) : new Error('unexpected');
    }}));
    assert.equal(calls,1);
  }
});
test('A single lost reconnect can recover and persistent failure remains fatal',async t => {
  t.mock.method(console,'warn',() => {});
  await Promise.all([true,false].map(async recover => {
    const input = reconnectCase();
    let calls=0;
    const delays = [];
    const result = restoreFixture({...input,pause:async ms => delays.push(ms),connect:async () => {
      if (++calls===1 || !recover) throw new HealthConnectionError('connect','network unavailable',true);
      input.connection.readyState=1;
      input.connection.db={databaseName:input.name};
    }});
    if (recover) await result;
    else await assert.rejects(result,/database check failed/);
    assert.equal(calls,recover ? 2 : 3);
    assert.deepEqual(delays,recover ? [2000] : [2000,6000]);
  }));
});
test('Distinguish wrong slot uniqueness from missing indexes or unrelated problems',() => {
  const report = inventory('ready');
  report.ready = false;
  const row = report.rows.find(item => item.name === 'bookingSlots');
  Object.assign(row,{status:'review',conflicts:[0],missing:[],extra:0});
  assertSlotConflict(report);
  for (const patch of [{conflicts:[1]},{extra:1},{missing:[0]},{status:'ready'}]) {
    const copy = structuredClone(report);
    Object.assign(copy.rows.find(item => item.name === 'bookingSlots'),patch);
    assert.throws(() => assertSlotConflict(copy));
  }
  report.rows[0].status='incomplete';
  assert.throws(() => assertSlotConflict(report));
});
test('Display known database failure types without exposing arbitrary fields',() => {
  assert.equal(fixtureDiagnostic({name:'MongoNetworkTimeoutError',message:'private'}),'MongoNetworkTimeoutError');
  assert.equal(fixtureDiagnostic({name:'private',message:'private'}),'Operation failed');
  assert.equal(fixtureDiagnostic({message:'private',code:13}),'Operation failed (code 13)');
  assert.equal(fixtureDiagnostic(new Error('Health database check failed')),'Test database connection or primary check failed');
});

test('Fit the Atlas Free database and namespace limits with a 96-bit random suffix',() => {
  const name = newMigrationName();
  assert.match(name,/^wh_test_mig_[a-f0-9]{24}$/);
  assert.ok(isMigrationName(name));
  assert.equal(Buffer.byteLength(name),36);
  assert.notEqual(newMigrationName(),name);
  for (const collection of Object.keys(plan)) assert.ok(Buffer.byteLength(name+'.'+collection) <= 95);
});

test('Reject the oversized V3 name and unrelated targets before opening or restoring a fixture',async () => {
  const suffix = 'f'.repeat(24);
  let calls = 0;
  for (const name of ['wh_test_migration_'+suffix,'wh_test_mig_'+suffix+'0','wh_test_mig_'+suffix.slice(1),
    'wh_test_mig_'+suffix.toUpperCase(),'wh_test_mig_'+suffix+'\n','watthood_staging',null,['wh_test_mig_'+suffix]]) {
    assert.equal(isMigrationName(name),false);
    const options = {...reconnectCase(),name,connect:async () => {calls++;}};
    await assert.rejects(openFixture({...options,owned:false}));
    await assert.rejects(restoreFixture(options));
  }
  assert.equal(calls,0);
  assert.equal(isMigrationName('wh_test_index_'+suffix),false);
});

test('Keep Atlas ping refusals distinct from authentication failures without retry or disclosure',async t => {
  const conn = mongoose.connection;
  const prior = Object.getOwnPropertyDescriptor(conn,'db');
  const input = {...reconnectCase(),name:newMigrationName(),owned:false,connection:conn};
  const fake = {databaseName:input.name,admin:() => ({command:async () => ({setName:'test',isWritablePrimary:true})}),
    command:async () => {throw Object.assign(new Error('private details'),{code:8000});}};
  const connect = t.mock.method(mongoose,'connect',async () => {});
  const disconnect = t.mock.method(mongoose,'disconnect',async () => {});
  Object.defineProperty(conn,'db',{configurable:true,value:fake});
  try {
    await assert.rejects(openFixture({...input,connect:() => connectHealthDatabase('private-uri',input.name,false)}),
      error => {
        assert.equal(fixtureDiagnostic(error),'ping - Atlas request rejected (code 8000)');
        assert.equal(error.retryable,false);
        assert.ok(!JSON.stringify(error).includes('private'));
        return true;
      });
    assert.equal(connect.mock.callCount(),1);
    assert.equal(disconnect.mock.callCount(),1);
  } finally {
    if (prior) Object.defineProperty(conn,'db',prior);
    else delete conn.db;
  }
});

test('Initial connection requires test mode, a fresh name and no ownership',async () => {
  let calls = 0;
  for (const change of [{owned:true},{name:'watthood_staging'},{name:'wh_test_mig_bad'},
    {env:{NODE_ENV:'production'}},{env:{NODE_ENV:'test',WATTHOOD_ENV:'staging'}},
    {env:{NODE_ENV:'test',WATTHOOD_STAGING_MIGRATION:'create-missing-collections'}},
    {connection:{readyState:1}}]) {
    const input = {...reconnectCase(),owned:false,...change,connect:async () => { calls++; }};
    await assert.rejects(openFixture(input));
  }
  assert.equal(calls,0);
});
test('Initial migration connection can recover without claiming the database',async t => {
  t.mock.method(console,'warn',() => {});
  const input = {...reconnectCase(),name:'wh_test_mig_'+'c'.repeat(24),owned:false};
  let calls=0;
  await openFixture({...input,pause:async ms => assert.equal(ms,2000),connect:async () => {
    if (++calls === 1) throw new HealthConnectionError('connect','DNS resolution',true);
    input.connection.readyState=1;
    input.connection.db={databaseName:input.name};
  }});
  assert.equal(calls,2);
  assert.equal(input.owned,false);
});
test('No initial retry on permanent, unknown or wrong-target failures',async () => {
  for (const error of [new HealthConnectionError('connect','authentication failed'),
    new HealthConnectionError('hello','replica set required'),
    new HealthConnectionError('target','unexpected database'),new Error('Health database check failed')]) {
    let calls=0;
    await assert.rejects(openFixture({...reconnectCase(),owned:false,connect:async () => {
      calls++;
      throw error;
    }}),actual => actual === error);
    assert.equal(calls,1);
  }
});
test('The shared connector classifies connection failures without leaking private values or retrying',async t => {
  const secret = 'do-not-print-this-example';
  let failure;
  const connect = t.mock.method(mongoose,'connect',async () => {throw failure;});
  const disconnect = t.mock.method(mongoose,'disconnect',async () => {});
  const cases = [
    [{code:18},false,'authentication failed (code 18)'],
    [{code:13},false,'access denied (code 13)'],
    [{code:8000},false,'Atlas request rejected (code 8000)'],
    [{code:'CERT_HAS_EXPIRED'},false,'TLS certificate validation'],
    [{name:'MongoParseError'},false,'invalid connection settings'],
    [{code:'EAI_AGAIN'},true,'DNS resolution'],
    [{code:'ECONNRESET'},true,'network unavailable'],
    [{name:'MongooseServerSelectionError'},true,'server selection or primary unavailable'],
    [{name:'MongoServerSelectionError',reason:{servers:new Map([['host',{error:{code:18}}]])}},false,'authentication failed (code 18)'],
    [{code:42},false,'database operation rejected (code 42)']
  ];
  for (const [details,retryable,label] of cases) {
    failure = Object.assign(new Error(secret),details);
    await assert.rejects(connectHealthDatabase('private-uri','fixture',true),error => {
      assert.ok(error instanceof HealthConnectionError);
      assert.equal(error.retryable,retryable);
      assert.equal(fixtureDiagnostic(error),'connect - '+label);
      assert.ok(!JSON.stringify(error).includes(secret));
      assert.ok(!error.stack.includes(secret));
      return true;
    });
  }
  assert.equal(connect.mock.callCount(),cases.length);
  assert.equal(disconnect.mock.callCount(),cases.length);
});
test('Check target, replica membership, primary and ping separately',async t => {
  const conn = mongoose.connection;
  const prior = Object.getOwnPropertyDescriptor(conn,'db');
  const fake = {databaseName:'wrong',admin:() => ({command:async () => hello}),
    command:async () => {throw Object.assign(new Error('private'),{code:89});}};
  let hello={};
  t.mock.method(mongoose,'connect',async () => {});
  t.mock.method(mongoose,'disconnect',async () => {});
  Object.defineProperty(conn,'db',{configurable:true,value:fake});
  async function check(expected,transient) {
    await assert.rejects(connectHealthDatabase('private-uri','fixture',true),error => {
      assert.equal(fixtureDiagnostic(error),expected);
      assert.equal(error.retryable,transient);
      return true;
    });
  }
  try {
    await check('target - unexpected database',false);
    fake.databaseName='fixture';
    await check('hello - replica set required',false);
    hello={setName:'fixture',isWritablePrimary:false};
    await check('hello - primary unavailable',true);
    hello.isWritablePrimary=true;
    await check('ping - network unavailable',true);
  } finally {
    if (prior) Object.defineProperty(conn,'db',prior);
    else delete conn.db;
  }
});
