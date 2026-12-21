import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import mongoose from 'mongoose';
import {HEALTH_ROUTE} from '@watthood/shared';
import {connectHealthDatabase,listenWhenReady} from '../src/config/stagingHealth.js';
import {indexPlan,inspectStagingIndexes,verifySchemaPlan} from '../src/config/stagingIndexes.js';
import {openFixture,restoreFixture,fixtureDiagnostic,assertSlotConflict} from './stagingFixture.mjs';

const uri = process.env.WATTHOOD_TEST_MONGO_URI;
delete process.env.WATTHOOD_TEST_MONGO_URI;
const name = 'wh_test_index_'+randomBytes(12).toString('hex');
let owned = false, listener, step = 'isolated replica set';
const db = () => mongoose.connection.db;
const connect = () => connectHealthDatabase(uri,name,false);
const restore = () => restoreFixture({name,owned,connection:mongoose.connection,connect});
function requireOwned() {
  assert.ok(owned && process.env.NODE_ENV === 'test' && /^wh_test_index_[0-9a-f]{24}$/.test(name));
  assert.equal(db().databaseName,name);
}
const check = () => inspectStagingIndexes(db(),name);
const plan = indexPlan();

// Only this disposable fixture creates indexes. Existing conflicting definitions stop the rehearsal.
async function rehearse() {
  requireOwned();
  const report = await check();
  assert.ok(report.rows.every(row => ['absent','ready','incomplete'].includes(row.status)),'Resolve conflicts before migration');
  let created = 0;
  for (const row of report.rows) {
    requireOwned();
    if (row.status === 'absent') await db().createCollection(row.name);
    if (!row.missing.length) continue;
    const specs = row.missing.map(i => structuredClone(plan[row.name][i]));
    await db().collection(row.name).createIndexes(specs);
    created += specs.length;
  }
  return created;
}
async function denied(app,scenario) {
  step = scenario+' startup refusal';
  // A metadata error or a port failure must never count as a successful denial.
  let denial;
  try { listener = await listenWhenReady(app,0,name); }
  catch (error) {
    if (error.code !== 'INDEX_NOT_READY') throw error.cause ?? error;
    denial = error.code;
  }
  assert.equal(denial,'INDEX_NOT_READY');
  assert.equal(mongoose.connection.readyState,0);
  step = scenario+' reconnect after confirmed refusal';
  await restore();
  requireOwned();
}
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(process.env.WATTHOOD_ENV,undefined);
  assert.ok(/^mongodb(\+srv)?:\/\//.test(uri || ''));
  const {default:app} = await import('../src/app.js');
  verifySchemaPlan(mongoose.models);
  step = 'opening the initial test connection';
  await openFixture({name,owned,connection:mongoose.connection,connect});
  step = 'verifying the empty test database';
  assert.equal(db().databaseName,name);
  const count = async () => (await db().listCollections({},{nameOnly:true}).toArray()).length;
  assert.equal(await count(),0);
  owned = true;

  step = 'empty database inventory';
  const empty = await check();
  assert.ok(!empty.ready && empty.rows.every(row => row.status === 'absent'));
  assert.equal(empty.collections,23);
  assert.equal(empty.indexes,52);
  await denied(app,'empty database');
  step = 'empty database post-denial count';
  assert.equal(await count(),0);
  console.log('PASS: Model plan matches 23 collections and 52 indexes. Empty startup refused without writes.');

  step = 'additive rehearsal and replay';
  assert.equal(await rehearse(),52);
  const ready = await check();
  assert.ok(ready.ready);
  assert.equal(await rehearse(),0);
  assert.deepEqual(await check(),ready);
  const {verifyReservationIndexes} = await import('../src/services/bookingReservation.service.js');
  await verifyReservationIndexes();
  console.log('PASS: Disposable index creation, exact metadata, booking uniqueness requirements and zero-change replay.');

  step = 'locate the unique booking slot constraint';
  const slots = () => db().collection('bookingSlots');
  const slotKey = {chargerId:1,startsAt:1};
  const slotIndexes = () => slots().listIndexes().toArray();
  const uniqueName = 'chargerId_1_startsAt_1';
  const conflictName = 'synthetic_wrong_definition';
  requireOwned();
  const before = (await slotIndexes()).find(index => index.name === uniqueName);
  assert.equal(before?.unique,true);
  assert.deepEqual(Object.entries(before.key),Object.entries(slotKey));

  step = 'remove the fixture slot constraint';
  await slots().dropIndex(uniqueName);
  step = 'inspect missing slot constraint';
  const missing = await check();
  assert.deepEqual(missing.rows.find(row => row.name === 'bookingSlots'),
    {name:'bookingSlots',status:'incomplete',missing:[0],conflicts:[],extra:0});
  await denied(app,'missing slot constraint');
  step = 'confirm missing state after reconnect';
  assert.deepEqual(await check(),missing);
  console.log('PASS: Missing slot constraint blocked startup and remained missing after reconnect.');

  // Use the already missing slot key. No second drop or redundant unique rebuild is needed.
  step = 'create non-unique fixture index';
  requireOwned();
  await slots().createIndex(slotKey,{name:conflictName,unique:false});
  step = 'inspect non-unique fixture index';
  const conflict = await check();
  assertSlotConflict(conflict);
  assert.ok(!JSON.stringify(conflict).includes(conflictName));
  step = 'refuse automatic repair of non-unique fixture index';
  await assert.rejects(rehearse(),/Resolve conflicts/);
  await denied(app,'non-unique slot constraint');
  step = 'confirm conflict after reconnect';
  assert.deepEqual(await check(),conflict);
  step = 'confirm preserved non-unique definition';
  const preserved = (await slotIndexes()).find(index => index.name === conflictName);
  assert.ok(preserved);
  assert.equal(preserved.unique ?? false,false);
  assert.deepEqual(Object.entries(preserved.key),Object.entries(slotKey));
  console.log('PASS: Non-unique slot index blocked repair and startup. Exact conflict preserved.');

  step = 'remove non-unique fixture index';
  requireOwned();
  await slots().dropIndex(conflictName);
  step = 'restore single missing unique constraint';
  assert.equal(await rehearse(),1);
  step = 'verify restored slot uniqueness';
  await verifyReservationIndexes();
  assert.deepEqual(await check(),ready);
  console.log('PASS: Only the missing unique slot index was rebuilt. All 52 definitions verified.');

  step = 'unique slot constraint and controlled listener';
  requireOwned();
  const slot = {chargerId:new mongoose.Types.ObjectId(),startsAt:new Date()};
  await slots().insertOne({...slot});
  await assert.rejects(slots().insertOne({...slot}),{code:11000});
  step = 'start health listener with restored indexes';
  listener = await listenWhenReady(app,0,name);
  const url = 'http://127.0.0.1:'+listener.port;
  const health = await fetch(url+HEALTH_ROUTE,{signal:AbortSignal.timeout(5000)});
  assert.equal(health.status,200);
  assert.equal((await health.json()).database,'connected');
  const closed = await fetch(url+'/api/v1/auth/login',{method:'POST',signal:AbortSignal.timeout(5000)});
  assert.equal(closed.status,404);
  await closed.text();
  assert.deepEqual(await check(),ready);
  assert.equal(await slots().countDocuments(),1);
  console.log('PASS: Duplicate slot rejected, controlled health startup passed. Login remained closed.');
} catch (error) {
  console.error('FAIL: Staging index verification at '+step+' - '+fixtureDiagnostic(error)+'.');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      if (mongoose.connection.readyState === 0) await restore();
      requireOwned();
      assert.equal(await db().dropDatabase(),true);
      console.log('PASS: Temporary index database removed');
    }
  } catch (error) {
    console.error('Cleanup failed. Check only '+name+'. '+fixtureDiagnostic(error));
    process.exitCode = 1;
  } finally {
    // Use the established connection for cleanup before closing the loopback server.
    try {
      if (listener) await listener.stop();
      else await mongoose.disconnect();
      assert.equal(mongoose.connection.readyState,0);
      if (listener) console.log('PASS: Health listener and test connection closed');
    } catch {
      console.error('FAIL: Test listener or database shutdown failed.');
      process.exitCode = 1;
    }
  }
}
