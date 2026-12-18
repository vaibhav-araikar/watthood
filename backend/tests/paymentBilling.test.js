import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentFixture } from '../scripts/paymentFixture.mjs';
import {
  calculateTestBill, buildTestInvoice, buildTestPosting, buildTestAttempt
} from '../src/utils/paymentBilling.js';

const draft = ({ booking, session, terms }) => buildTestInvoice(booking, session, terms);
const operation = 'a'.repeat(32);

test('Electricity remains whole and the fee is added on top', () => {
  assert.deepEqual(calculateTestBill(16000, 500, 0), {
    electricityCostPaise: 16000, platformFeePaise: 800, feeTaxPaise: 0, totalPaise: 16800
  });
});

test('Round below, at and above half paise using integers', () => {
  assert.deepEqual([109, 110, 111].map(x => calculateTestBill(x, 500, 0).platformFeePaise), [5, 6, 6]);
  assert.deepEqual(calculateTestBill(110, 500, 2500), {
    electricityCostPaise: 110, platformFeePaise: 6, feeTaxPaise: 2, totalPaise: 118
  });
});

test('No implicit fee or synthetic tax and no numeric coercion', () => {
  for (const invalid of [undefined, null, true, '5', {}, NaN, Infinity, -1, 1.2, 2 ** 53]) {
    assert.throws(() => calculateTestBill(invalid, 0, 0));
    assert.throws(() => calculateTestBill(1, invalid, 0));
    assert.throws(() => calculateTestBill(1, 0, invalid));
  }
  assert.throws(() => calculateTestBill(1, 10001, 0));
  assert.throws(() => calculateTestBill(1, 0, 10001));
});

test('Preserve safe totals and reject overflow after adding fees', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(calculateTestBill(max, 0, 0).totalPaise, max);
  assert.throws(() => calculateTestBill(max, 1, 0));
  assert.equal(calculateTestBill(4000000000000001, 5000, 0).platformFeePaise, 2000000000000001);
});

test('Require test terms and completed linked records', () => {
  const f = paymentFixture();
  assert.throws(() => buildTestInvoice(f.booking, f.session, null));
  for (const [where, key, value] of [
    ['terms', 'mode', 'live'], ['terms', 'policyVersion', ''], ['terms', 'acceptedAt', new Date(NaN)],
    ['terms', 'acceptedAt', new Date('2026-01-06')], ['terms', 'testFeeTaxBps', undefined],
    ['session', 'platformFeePaise', 0], ['session', 'status', 'charging'], ['booking', 'status', 'cancelled'],
    ['session', 'electricityCostPaise', 15999], ['session', 'energyConsumedWh', -1],
    ['session', 'pricePerKWhPaise', 900], ['terms', 'pricePerKWhPaise', 750],
    ['session', 'finalReadingId', f.session.initialReadingId], ['session', 'initialReadingId', undefined],
    ['terms', '_id', 'invalid'], ['session', '_id', null]
  ]) {
    const changed = structuredClone(f);
    changed[where][key] = value;
    assert.throws(() => draft(changed), where + '.' + key);
  }
});

test('Reject mismatched identities and currencies across all three records', () => {
  for (const record of ['terms', 'session', 'booking']) {
    for (const key of ['currency', 'driverId', 'hostId', 'chargerId', record === 'booking' ? '_id' : 'bookingId']) {
      const f = paymentFixture();
      f[record][key] = key === 'currency' ? 'USD' : 'f'.repeat(24);
      assert.throws(() => draft(f));
    }
  }
  const f = paymentFixture();
  f.session.vehicleId = 'a'.repeat(24);
  assert.throws(() => draft(f));
});

test('Invoice uses agreed fields only and never mutates a source record', () => {
  const f = paymentFixture();
  Object.assign(f.session, { totalPaise: 1, token: 'private', evidence: 'private' });
  const before = structuredClone(f);
  const invoice = draft(f);
  assert.equal(invoice.totalPaise, 16800);
  assert.equal('token' in invoice || 'evidence' in invoice, false);
  assert.deepEqual(before, f);
  f.terms.acceptedAt.setTime(0);
  assert.notEqual(+invoice.acceptedAt, 0);
});

test('Zero subtotal stays zero with no posting or checkout', () => {
  const f = paymentFixture();
  Object.assign(f.session, { energyConsumedWh: 0, electricityCostPaise: 0 });
  const bill = draft(f);
  assert.equal(bill.totalPaise, 0);
  assert.equal(buildTestPosting(bill), null);
  assert.throws(() => buildTestAttempt(bill, operation), /Zero balance/);
});

test('Use the already rounded charging subtotal for tiny sessions', () => {
  const f = paymentFixture();
  Object.assign(f.session, { energyConsumedWh: 2, electricityCostPaise: 2 });
  assert.equal(draft(f).electricityCostPaise, 2);
});

test('Build balanced gross posting and fake checkout from the invoice', () => {
  const f = paymentFixture();
  f.terms.testFeeTaxBps = 1000;
  const invoice = { ...draft(f), _id: 'c'.repeat(24) };
  const entry = buildTestPosting(invoice);
  assert.equal(entry.hostCreditPaise, 16000);
  assert.equal(entry.platformCreditPaise, 800);
  assert.equal(entry.taxCreditPaise, 80);
  assert.equal(entry.receivableDebitPaise, 16880);
  assert.equal(buildTestAttempt(invoice, operation).amountPaise, 16880);
  assert.throws(() => buildTestAttempt(invoice, 'bad'));
  invoice.totalPaise++;
  assert.throws(() => buildTestPosting(invoice));
  assert.throws(() => buildTestAttempt(invoice, operation));
});
