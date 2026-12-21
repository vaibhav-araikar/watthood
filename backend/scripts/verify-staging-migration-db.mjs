import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {connectHealthDatabase,listenWhenReady} from '../src/config/stagingHealth.js';
import {inspectStagingIndexes,indexPlan} from '../src/config/stagingIndexes.js';
import {rehearseMigration,runStagingMigration,safeFailure} from './stagingMigration.mjs';
import {openFixture,restoreFixture,fixtureDiagnostic,newMigrationName,isMigrationName} from './stagingFixture.mjs';

const name = newMigrationName();
const uri = process.env.WATTHOOD_TEST_MONGO_URI;
delete process.env.WATTHOOD_TEST_MONGO_URI;
const db = () => mongoose.connection.db;
const connect = () => connectHealthDatabase(uri,name,false);
let owned = false, step = 'checking test isolation', listener;
function fixture() {
  assert.ok(owned && process.env.NODE_ENV === 'test' && isMigrationName(name));
  assert.equal(db()?.databaseName,name);
  return db();
}
const catalog = async () => (await fixture().listCollections({},{nameOnly:true}).toArray()).map(x=>x.name).sort();
const preview = () => rehearseMigration(name,[]);
const apply = id => rehearseMigration(name,['--apply',id]);

try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(process.env.WATTHOOD_ENV,undefined);
  assert.ok(/^mongodb(\+srv)?:\/\//.test(uri ?? ''));
  const {default:app} = await import('../src/app.js');
  step = 'checking the test database and namespace lengths';
  assert.ok(isMigrationName(name) && Buffer.byteLength(name) <= 38);
  for (const collection of Object.keys(indexPlan())) {
    assert.ok(Buffer.byteLength(name+'.'+collection) <= 95);
  }
  console.log('PASS: Disposable migration database fits 38 bytes and all namespaces fit 95 bytes.');
  step = 'opening the initial test connection';
  await openFixture({name,owned,connection:mongoose.connection,connect});
  step = 'verifying the empty test database';
  assert.equal(db().databaseName,name);
  assert.equal((await db().listCollections({},{nameOnly:true}).toArray()).length,0);
  owned = true;
  step = 'checking test isolation and planning';
  await assert.rejects(runStagingMigration([]));
  await assert.rejects(rehearseMigration('watthood_staging',[]),/disposable/);
  await assert.rejects(rehearseMigration('wh_test_mig_'+'0'.repeat(24),[]),/disposable/);
  const first = await preview();
  assert.equal(first.status,'planned');
  assert.equal(first.create.length,23);
  assert.deepEqual(await preview(),first);
  await assert.rejects(apply('0'.repeat(64)),/mismatched/);
  assert.deepEqual(await catalog(),[]);
  console.log('PASS: Isolated target, read-only planning and incorrect approval refusal.');

  step = 'rehearsing a real transaction abort';
  // Fail after earlier DDL succeeds. The server must roll back all earlier collection and index writes.
  const instance = fixture();
  const original = instance.createCollection;
  let attempted = 0;
  instance.createCollection = async function(...args) {
    if (++attempted === 4) throw new Error('synthetic private detail');
    return original.apply(this,args);
  };
  try {
    await assert.rejects(apply(first.planId),error => {
      // Preserve a real, sanitized DDL failure if the server rejected an earlier operation.
      if (attempted !== 4) throw error;
      return /creating adminSessions/.test(safeFailure(error)) && !safeFailure(error).includes('private');
    });
  } finally { delete instance.createCollection; }
  assert.equal(attempted,4);
  assert.deepEqual(await catalog(),[]);
  console.log('PASS: Injected interruption rolled back earlier collection and index creation.');

  step = 'checking incomplete and conflicting existing collections';
  await fixture().createCollection('bookingSlots');
  const slots = fixture().collection('bookingSlots');
  const key = {chargerId:1,startsAt:1};
  const marker = {chargerId:new mongoose.Types.ObjectId(),startsAt:new Date()};
  await slots.insertOne({...marker});
  const hold = {status:'blocked',blocked:['bookingSlots']};
  assert.deepEqual(await preview(),hold);
  assert.deepEqual(await apply(first.planId),hold);
  step = 'creating test slot conflict';
  await slots.createIndex(key,{name:'synthetic_slot_conflict'});
  assert.deepEqual(await apply(first.planId),hold);
  step = 'inspecting preserved test slot conflict';
  const preserved = (await slots.listIndexes().toArray()).find(item => item.name === 'synthetic_slot_conflict');
  assert.ok(preserved);
  assert.deepEqual(Object.entries(preserved.key),Object.entries(key));
  assert.equal(preserved.unique ?? false,false);
  assert.deepEqual(await catalog(),['bookingSlots']);
  assert.equal(await slots.countDocuments(marker),1);
  console.log('PASS: Partial and conflicting schemas block all writes and preserve records.');

  step = 'changing the test fixture and rejecting stale approval';
  // Only the fixture changes this deliberately invalid test index.
  fixture();
  await slots.dropIndex('synthetic_slot_conflict');
  await slots.createIndexes(indexPlan().bookingSlots);
  await assert.rejects(apply(first.planId),/Stale/);
  assert.deepEqual(await catalog(),['bookingSlots']);
  const next = await preview();
  assert.equal(next.create.length,22);
  assert.notEqual(next.planId,first.planId);
  step = 'applying the revised collection plan';
  assert.deepEqual(await apply(next.planId),{status:'applied',planId:next.planId,collections:22,indexes:50});
  assert.equal((await inspectStagingIndexes(fixture(),name)).ready,true);
  assert.deepEqual(await preview(),{status:'ready',create:[]});
  await assert.rejects(apply(next.planId),/Stale/);
  assert.equal(await slots.countDocuments(marker),1);
  await assert.rejects(slots.insertOne({...marker}),{code:11000});
  assert.equal((await catalog()).length,23);
  console.log('PASS: Stale plan denied, 22 missing collections and 50 indexes committed, replay refused.');

  step = 'confirming health-only startup';
  listener = await listenWhenReady(app,0,name);
  const base = 'http://127.0.0.1:'+listener.port;
  for (const [path,method,status] of [['/api/v1/health','GET',200],['/api/v1/auth/login','POST',404]]) {
    const res = await fetch(base+path,{method,signal:AbortSignal.timeout(5000)});
    assert.equal(res.status,status);
    await res.text();
  }
  console.log('PASS: All 23 collections and 52 indexes ready. Health opened and login remained closed.');
} catch (error) {
  const detail = safeFailure(error);
  console.error('FAIL: Migration rehearsal while '+step+'. '+(detail.startsWith('Operation failed') ? fixtureDiagnostic(error) : detail));
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      if (mongoose.connection.readyState === 0) await restoreFixture({name,owned,connection:mongoose.connection,connect});
      assert.equal(await fixture().dropDatabase(),true);
      console.log('PASS: Temporary migration database removed');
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
