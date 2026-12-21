import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {inspectionDiagnostic} from '../src/config/stagingIndexes.js';
import {HealthConnectionError} from '../src/config/stagingHealth.js';

// Keep the full 96-bit suffix and fit the 38-byte Atlas Free database limit.
export function newMigrationName() {
  return 'wh_test_mig_'+randomBytes(12).toString('hex');
}

export function isMigrationName(name) {
  return typeof name === 'string' && /^wh_test_mig_[a-f0-9]{24}$/.test(name);
}

// Opening a fresh database never grants ownership. The caller still has to prove it is empty.
export async function openFixture(input) {
  return connectFixture(input,false);
}

// Only reconnect a previously owned disposable fixture after a deliberate disconnect.
export async function restoreFixture(input) {
  return connectFixture(input,true);
}

async function connectFixture({name,owned,connection,connect,pause = wait,env = process.env},restoring) {
  // The health connector repeats the database, replica primary and ping checks on every attempt.
  function requireDisconnected() {
    assert.equal(owned,restoring);
    assert.equal(env.NODE_ENV,'test');
    assert.equal(env.WATTHOOD_ENV,undefined);
    assert.equal(env.WATTHOOD_STAGING_MIGRATION,undefined);
    assert.ok(typeof name === 'string' && (isMigrationName(name) || /^wh_test_index_[a-f0-9]{24}$/.test(name)));
    assert.ok(Buffer.byteLength(name) <= 38);
    assert.equal(connection.readyState,0);
  }
  const delays = [2000,6000];
  for (let attempt=0; ; attempt++) {
    requireDisconnected();
    try {
      await connect();
      break;
    } catch (error) {
      if (!(error instanceof HealthConnectionError) || !error.retryable || attempt >= delays.length) throw error;
      requireDisconnected();
      console.warn('Test connection attempt '+(attempt+1)+' failed at '+fixtureDiagnostic(error)+
        '. Retrying in '+(delays[attempt]/1000)+' seconds.');
      await pause(delays[attempt]);
    }
  }
  assert.equal(connection.readyState,1);
  assert.equal(connection.db?.databaseName,name);
}

export function fixtureDiagnostic(error) {
  if (error instanceof HealthConnectionError) {
    const code = Number.isSafeInteger(error.code) ? ' (code '+error.code+')' : '';
    return error.phase+' - '+error.reason+code;
  }
  const detail = inspectionDiagnostic(error);
  if (detail !== 'Operation failed') return detail;
  if (error?.message === 'Health database check failed') return 'Test database connection or primary check failed';
  const allowed = ['MongoNetworkError','MongoNetworkTimeoutError','MongoServerSelectionError',
    'MongooseServerSelectionError','MongoServerError','MongoNotConnectedError','MongoTopologyClosedError',
    'MongoOperationTimeoutError','MongoExpiredSessionError','MongoInvalidArgumentError','TypeError','TimeoutError'];
  return allowed.includes(error?.name) ? error.name : detail;
}

// Ensure we saw this exact slot conflict, not just an arbitrary "review" outcome.
export function assertSlotConflict(report) {
  const row = report.rows.find(item => item.name === 'bookingSlots');
  assert.equal(report.ready,false);
  assert.deepEqual(row,{name:'bookingSlots',status:'review',missing:[],conflicts:[0],extra:0});
  assert.ok(report.rows.every(item => item.name === 'bookingSlots' || item.status === 'ready'));
}
