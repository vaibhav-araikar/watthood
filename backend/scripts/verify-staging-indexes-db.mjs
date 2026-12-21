import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import mongoose from 'mongoose';
import {HEALTH_ROUTE} from '@watthood/shared';
import {connectHealthDatabase,listenWhenReady} from '../src/config/stagingHealth.js';
import {indexPlan,inspectStagingIndexes,verifySchemaPlan,inspectionDiagnostic} from '../src/config/stagingIndexes.js';

const uri = process.env.WATTHOOD_TEST_MONGO_URI;
delete process.env.WATTHOOD_TEST_MONGO_URI;
const name = 'wh_test_index_'+randomBytes(12).toString('hex');
let owned = false, listener, step = 'isolated replica set';
const db = () => mongoose.connection.db;
const connect = () => connectHealthDatabase(uri,name,false);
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
async function denied(app) {
  // A metadata error or a port failure must never count as a successful denial.
  let denial;
  try { listener = await listenWhenReady(app,0,name); }
  catch (error) {
    if (error.code !== 'INDEX_NOT_READY') throw error.cause ?? error;
    denial = error.code;
  }
  assert.equal(denial,'INDEX_NOT_READY');
  assert.equal(mongoose.connection.readyState,0);
  await connect();
  requireOwned();
}
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.ok(/^mongodb(\+srv)?:\/\//.test(uri || ''));
  const {default:app} = await import('../src/app.js');
  verifySchemaPlan(mongoose.models);
  await connect();
  assert.equal(db().databaseName,name);
  const count = async () => (await db().listCollections({},{nameOnly:true}).toArray()).length;
  assert.equal(await count(),0);
  owned = true;

  step = 'empty database inventory';
  const empty = await check();
  assert.ok(!empty.ready && empty.rows.every(row => row.status === 'absent'));
  assert.equal(empty.collections,23);
  assert.equal(empty.indexes,52);
  step = 'empty database startup denial';
  await denied(app);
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

  step = 'missing index and failed startup';
  const slots = () => db().collection('bookingSlots');
  const slotKey = {chargerId:1,startsAt:1};
  requireOwned();
  await slots().dropIndex('chargerId_1_startsAt_1');
  const missing = await check();
  assert.equal(missing.rows.find(row => row.name === 'bookingSlots').status,'incomplete');
  await denied(app);
  assert.deepEqual(await check(),missing);
  assert.equal(await rehearse(),1);

  step = 'wrong uniqueness and conflict refusal';
  requireOwned();
  await slots().dropIndex('chargerId_1_startsAt_1');
  await slots().createIndex(slotKey,{name:'synthetic_wrong_definition'});
  const conflict = await check();
  assert.equal(conflict.rows.find(row => row.name === 'bookingSlots').status,'review');
  assert.ok(!JSON.stringify(conflict).includes('synthetic_wrong_definition'));
  await assert.rejects(rehearse(),/Resolve conflicts/);
  await denied(app);
  assert.deepEqual(await check(),conflict);
  assert.ok(await slots().indexExists('synthetic_wrong_definition'));
  requireOwned();
  await slots().dropIndex('synthetic_wrong_definition');
  assert.equal(await rehearse(),1);
  console.log('PASS: Missing and conflicting slot indexes blocked startup. Inspection preserved both states.');

  step = 'unique slot constraint and controlled listener';
  requireOwned();
  const slot = {chargerId:new mongoose.Types.ObjectId(),startsAt:new Date()};
  await slots().insertOne({...slot});
  await assert.rejects(slots().insertOne({...slot}),{code:11000});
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
  await listener.stop();
  listener = undefined;
  assert.equal(mongoose.connection.readyState,0);
  console.log('PASS: Duplicate slot rejected, controlled health startup and shutdown passed. Login remained closed.');
} catch (error) {
  console.error('FAIL: Staging index verification at '+step+' - '+inspectionDiagnostic(error)+'.');
  process.exitCode = 1;
} finally {
  try {
    if (listener) await listener.stop();
    if (owned) {
      if (mongoose.connection.readyState === 0) await connect();
      requireOwned();
      assert.equal(await db().dropDatabase(),true);
      console.log('PASS: Temporary index database removed');
    }
  } catch {
    console.error('Cleanup failed. Check only '+name);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
