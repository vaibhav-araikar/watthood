import test from 'node:test';
import assert from 'node:assert/strict';
import { caseDatabaseEnabled, coordinateCaseOpening } from '../src/utils/incidentReconciliation.js';

const joint = 'wh_test_reconcile_0123456789abcdef';
const original = 'wh_test_disputes_0123456789abcdef0123';
const isolated = { NODE_ENV:'test', DISPUTES_TEST_ENABLED:'true' };
const enabled = { ...isolated, BOOKING_RECONCILIATION_TEST_ENABLED:'true', INCIDENT_RECONCILIATION_TEST_ENABLED:'true' };

test('Retain the original dispute fixture activation rules', () => {
  assert.equal(caseDatabaseEnabled(original, isolated), true);
  assert.equal(caseDatabaseEnabled(original, { NODE_ENV:'test' }), false);
  assert.equal(caseDatabaseEnabled(joint, isolated), false);
});
test('Require explicit joint activation and both independent test switches', () => {
  assert.equal(caseDatabaseEnabled(joint, enabled), true);
  for (const key of Object.keys(enabled)) {
    for (const value of [undefined, 'false', true, 'TRUE', 'production']) {
      assert.equal(caseDatabaseEnabled(joint, { ...enabled, [key]:value }), false);
    }
  }
});
test('Refuse ordinary names, malformed test names and other test databases', () => {
  for (const name of [null, {}, 'watthood_dev', 'wh_test_other_0123456789abcdef', joint+'0',
    joint.slice(0,-1), joint.toUpperCase(), original+'a', 'x'+joint, joint+'\n']) {
    assert.equal(caseDatabaseEnabled(name, enabled), false);
  }
});
test('Coordinate the exact confirmed booking without changing the supplied object', async () => {
  const booking = Object.freeze({ _id:'key', status:'confirmed', revision:4, driverId:'private' });
  const calls = [];
  await coordinateCaseOpening(booking, async (...args) => calls.push(args));
  assert.deepEqual(calls, [['bookings', { _id:'key', status:'confirmed' }, 409]]);
});
test('A stale booking lock aborts case opening', async () => {
  const failure = new Error('Synthetic conflict');
  await assert.rejects(coordinateCaseOpening({ _id:'key', status:'confirmed' },
    async () => { throw failure; }), error => error === failure);
});
test('Keep prior and active session reporting independent of the confirmed-booking lock', async () => {
  for (const status of ['requested','rejected','expired','cancelled','in_progress','completed','no_show']) {
    await coordinateCaseOpening({ _id:'key', status }, () => assert.fail('Unexpected booking write'));
  }
});
