import test from 'node:test';
import assert from 'node:assert/strict';
import { lineTotal, refundLines, journalState, compareStatement, settlementRow } from '../src/utils/paymentSettlement.js';
import Journal from '../src/models/paymentSettlement.model.js';
import { createTestSettlement } from '../src/services/paymentSettlement.service.js';

const invoice = { electricityCostPaise: 10000, platformFeePaise: 500, feeTaxPaise: 50, totalPaise: 10550 };
const a = 'a'.repeat(32);
const b = 'b'.repeat(32);
const c = 'c'.repeat(32);
const partial = { hostPaise: 2000, feePaise: 100, taxPaise: 10 };
const full = { hostPaise: 10000, feePaise: 500, taxPaise: 50 };
const host = { hostPaise: 10000, feePaise: 0, taxPaise: 0 };
const row = settlementRow;
const refund = row('refund', 'reserved', a, 1, partial);
const confirm = row('refund', 'confirmed', a, 2, partial);
const reduce = (...entries) => journalState(invoice, entries);

test('Require test-only settlement database', async () => {
  await assert.rejects(createTestSettlement('test_12345678'), error => error.status === 503);
});
test('Require explicit nonnegative integer refund lines with a positive sum', () => {
  assert.deepEqual(refundLines(partial), partial);
  for (const value of [NaN, Infinity, -1, false, 1.5, '5', null, undefined, 2 ** 53]) {
    assert.throws(() => refundLines({ ...partial, feePaise: value }));
  }
  assert.throws(() => refundLines({ ...partial, extra: 0 }));
  assert.throws(() => refundLines({ ...host, hostPaise: 0 }));
  assert.throws(() => lineTotal({ ...partial, hostPaise: Number.MAX_SAFE_INTEGER }));
});
test('Reservation keeps all money unchanged until confirmation', () => {
  const state = reduce(refund);
  assert.equal(state.pending.operationId, a);
  assert.equal(state.refundedPaise, 0);
  assert.deepEqual(state.remaining, full);
  assert.equal(refund.clearingCreditPaise, 0);
  assert.equal(confirm.clearingCreditPaise, 2110);
});
test('Enforce cumulative ceilings independently for each line', () => {
  const state = reduce(refund, confirm);
  assert.deepEqual(state.remaining, { hostPaise: 8000, feePaise: 400, taxPaise: 40 });
  for (const key of Object.keys(full)) {
    const excess = { hostPaise: 0, feePaise: 0, taxPaise: 0, [key]: state.remaining[key] + 1 };
    assert.throws(() => reduce(refund, confirm, row('refund', 'reserved', b, 3, excess)));
  }
});
test('Full refund leaves no host payout', () => {
  const entries = [row('refund', 'reserved', a, 1, full), row('refund', 'confirmed', a, 2, full)];
  assert.equal(reduce(...entries).refundedPaise, invoice.totalPaise);
  assert.throws(() => reduce(...entries, row('payout', 'reserved', b, 3, host)));
});
test('A failed refund releases the reservation and retains its operation identity', () => {
  const failed = row('refund', 'failed', a, 2, partial);
  assert.deepEqual(reduce(refund, failed).remaining, full);
  assert.throws(() => reduce(refund, failed, { ...refund, sequence: 3 }));
  assert.equal(reduce(refund, failed, { ...refund, sequence: 3, operationId: b }).pending.operationId, b);
});
test('Pending refund blocks another refund and payout', () => {
  assert.throws(() => reduce(refund, row('refund', 'reserved', b, 2, partial)));
  assert.throws(() => reduce(refund, row('payout', 'reserved', b, 2, host)));
});
test('Dispute freezes confirmation until matching release', () => {
  const held = row('dispute', 'held', b, 2);
  assert.throws(() => reduce(refund, held, { ...confirm, sequence: 3 }));
  assert.throws(() => reduce(refund, held, row('dispute', 'released', c, 3)));
  assert.equal(reduce(refund, held, row('dispute', 'released', b, 3),
    { ...confirm, sequence: 4 }).refundedPaise, 2110);
});
test('Pay only remaining host entitlement and block further automatic movement', () => {
  const owed = { ...host, hostPaise: 8000 };
  const entries = [refund, confirm, row('payout', 'reserved', b, 3, owed), row('payout', 'confirmed', b, 4, owed)];
  const state = reduce(...entries);
  assert.equal(state.paidPaise, 8000);
  assert.equal(state.remaining.hostPaise, 0);
  assert.equal(lineTotal(state.remaining), 440);
  assert.throws(() => reduce(...entries, row('refund', 'reserved', c, 5, partial)));
  assert.throws(() => reduce(...entries, row('payout', 'reserved', c, 5, owed)));
  assert.throws(() => reduce(refund, confirm, row('payout', 'reserved', b, 3, host)));
});
test('Reject corrupt sequence, operation identity, split and posting', () => {
  for (const patch of [{ sequence: 3 }, { operationId: b }, { hostPaise: 0 }, { kind: 'payout' },
    { clearingCreditPaise: 0 }, { phase: 'other' }]) assert.throws(() => reduce(refund, { ...confirm, ...patch }));
});
test('Compare all signed-off simulator statement fields without coercion', () => {
  const capture = { account: 'test_12345678', paymentId: a, orderId: b, amountPaise: 10550 };
  const expected = { account: capture.account, paymentId: a, orderId: b, hostId: c, capturedPaise: 10550,
    paidPaise: 0, refundedPaise: 0, mode: 'test', currency: 'INR', provider: 'fake' };
  assert.deepEqual(compareStatement(capture, c, reduce(), expected), []);
  for (const key of Object.keys(expected)) {
    assert.deepEqual(compareStatement(capture, c, reduce(), { ...expected, [key]: null }), [key]);
  }
});
test('Journal disallows rewrites and unbalanced confirmations', async () => {
  const data = { ...confirm, invoiceId: a.slice(0, 24), captureId: b.slice(0, 24), hostId: c.slice(0, 24),
    account: 'test_12345678', paymentId: a, provider: 'fake', currency: 'INR', mode: 'test' };
  await new Journal(data).validate();
  await assert.rejects(new Journal({ ...data, clearingCreditPaise: 1 }).validate());
  await assert.rejects(new Journal({ ...data, kind: 'payout' }).validate());
  await assert.rejects(Journal.updateOne({}, { $set: { phase: 'failed' } }).exec(), /Append-only/);
  await assert.rejects(Journal.deleteMany({}).exec(), /Append-only/);
});
