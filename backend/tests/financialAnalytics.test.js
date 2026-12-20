import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { paymentFixture } from '../scripts/paymentFixture.mjs';
import { buildTestAttempt, buildTestInvoice, buildTestPosting } from '../src/utils/paymentBilling.js';
import { simulateOrder } from '../src/utils/paymentSimulator.js';
import { settlementRow } from '../src/utils/paymentSettlement.js';
import { financialSources, financeEnabled, buildFinancialSnapshot } from '../src/utils/financialAnalytics.js';
import { rowLimit } from '../src/utils/adminAnalytics.js';

const account = 'test_12345678', at = new Date('2026-12-20T00:00:00Z');
const key = () => randomBytes(16).toString('hex');
const id = () => randomBytes(12).toString('hex');
const empty = () => Object.fromEntries(Object.keys(financialSources).map(k => [k, []]));
const report = data => buildFinancialSnapshot(data, account, at);
const conflict = data => assert.throws(() => report(data), { status: 409, message: 'Financial reconciliation unavailable' });

function seed({ data = empty(), paid = true, zero = false, large = false } = {}) {
  const { booking, session, terms } = paymentFixture();
  terms.testFeeTaxBps = 1000;
  if (zero) session.electricityCostPaise = session.energyConsumedWh = 0;
  if (large) {
    session.pricePerKWhPaise = booking.pricePerKWhPaise = terms.pricePerKWhPaise = 1000;
    session.energyConsumedWh = session.electricityCostPaise = 5000000000000000;
  }
  const invoice = { _id: id(), ...buildTestInvoice(booking, session, terms) };
  data.bookings.push(booking);
  data.chargingSessions.push(session);
  data.billingTerms.push(terms);
  data.invoices.push(invoice);
  if (zero) return data;
  data.invoicePostings.push({ _id: id(), ...buildTestPosting(invoice) });
  if (!paid) return data;
  const attempt = { _id: id(), ...buildTestAttempt(invoice, key()) };
  const expected = simulateOrder(account, attempt);
  const order = { _id: id(), ...expected, attemptId: attempt._id, invoiceId: invoice._id, status: 'captured' };
  const event = { _id: id(), ...expected, status: 'applied', type: 'captured', paymentId: key(), eventId: key() };
  const capture = { _id: id(), ...expected, paymentId: event.paymentId, eventId: event.eventId, invoiceId: invoice._id,
    attemptId: attempt._id, clearingDebitPaise: invoice.totalPaise, receivableCreditPaise: invoice.totalPaise };
  data.paymentAttempts.push(attempt);
  data.paymentCheckouts.push(order);
  data.paymentEvents.push(event);
  data.paymentCaptures.push(capture);
  return data;
}
const lines = { hostPaise: 4000, feePaise: 200, taxPaise: 20 };
function entry(data, kind, phase, split, op = key(), index = 0) {
  const bill = data.invoices[index], capture = data.paymentCaptures[index];
  const sequence = 1 + data.paymentSettlementJournal.filter(row => row.invoiceId === bill._id).length;
  data.paymentSettlementJournal.push({ _id: id(), account, mode: 'test', currency: 'INR', provider: 'fake',
    hostId: bill.hostId, invoiceId: bill._id, paymentId: capture.paymentId, captureId: capture._id,
    ...settlementRow(kind, phase, op, sequence, split) });
  return op;
}
test('Finance activation requires a separate test switch and payment simulator namespace', () => {
  const name = 'wh_test_pay_' + 'a'.repeat(20);
  const env = { NODE_ENV: 'test', ADMIN_FINANCE_TEST_ENABLED: 'true' };
  assert.ok(financeEnabled(env, name));
  for (const other of ['watthood_dev', name + 'b', name.replace('pay', 'analytics')]) assert.ok(!financeEnabled(env, other));
  assert.ok(!financeEnabled({ ...env, NODE_ENV: 'production' }, name));
  assert.ok(!financeEnabled({ NODE_ENV: 'test', ADMIN_ANALYTICS_TEST_ENABLED: 'true' }, name));
});
test('Empty provisioned simulator returns zero balances', () => {
  const view = report(empty());
  assert.ok([...Object.values(view.paise), ...Object.values(view.counts)].every(n => n === 0));
});
test('A zero bill needs no posting or checkout', () => {
  const view = report(seed({ zero: true }));
  assert.equal(view.counts.zeroBalance, 1);
  assert.equal(view.paise.due, 0);
  assert.equal(view.counts.captured, 0);
});
test('Unpaid invoice and ready checkout are receivables only', () => {
  const data = seed();
  data.paymentCheckouts[0].status = 'ready';
  data.paymentCaptures = [];
  data.paymentEvents = [];
  const p = report(data).paise;
  assert.equal(p.due, 16880);
  assert.equal(p.grossCaptured + p.platformFees + p.hostEarnings + p.feeTax, 0);
});
test('Separate gross collections, platform fees, fee tax and host earnings', () => {
  const p = report(seed()).paise;
  assert.equal(p.grossCaptured, 16880);
  assert.equal(p.platformFees, 800);
  assert.equal(p.feeTax, 80);
  assert.equal(p.hostEarnings, 16000);
  assert.equal(p.hostOutstanding, 16000);
  assert.ok(!Object.hasOwn(p, 'profit'));
});
test('Late authorization and duplicate capture events add no money', () => {
  const data = seed(), before = report(data);
  const original = data.paymentEvents[0];
  data.paymentEvents.push({ ...original, _id: id(), eventId: key(), status: 'duplicate' },
    { ...original, _id: id(), eventId: key(), status: 'observed', type: 'authorized' });
  assert.deepEqual(report(data), before);
});
test('A partial confirmed refund reverses only the specified lines in sequence order', () => {
  const data = seed();
  const op = entry(data, 'refund', 'reserved', lines);
  entry(data, 'refund', 'confirmed', lines, op);
  data.paymentSettlementJournal.reverse();
  const p = report(data).paise;
  assert.equal(p.refunded, 4220);
  assert.equal(p.netCollected, 12660);
  assert.equal(p.platformFees, 600);
  assert.equal(p.feeTax, 60);
  assert.equal(p.hostOutstanding, 12000);
  assert.equal(data.paymentSettlementJournal[0].sequence, 2);
});
test('Full refund preserves gross capture history with zero net collections', () => {
  const data = seed(), all = { hostPaise: 16000, feePaise: 800, taxPaise: 80 };
  const op = entry(data, 'refund', 'reserved', all);
  entry(data, 'refund', 'confirmed', all, op);
  const view = report(data);
  assert.equal(view.counts.fullyRefunded, 1);
  assert.equal(view.paise.grossCaptured, 16880);
  assert.equal(view.paise.netCollected + view.paise.hostEarnings + view.paise.platformFees + view.paise.feeTax, 0);
});
test('Hold takes precedence over a reservation without double counting host funds', () => {
  const data = seed();
  entry(data, 'refund', 'reserved', lines);
  const hold = entry(data, 'dispute', 'held');
  const p = report(data).paise;
  assert.equal(p.hostOnHold, 16000);
  assert.equal(p.hostReserved + p.hostUnreserved, 0);
  assert.equal(p.pendingRefunds, 4220);
  assert.equal(p.refunded, 0);
  entry(data, 'dispute', 'released', undefined, hold);
  assert.equal(report(data).paise.hostReserved, 4000);
});
test('Failed payout releases the reservation without reducing earnings', () => {
  const data = seed(), split = { hostPaise: 16000, feePaise: 0, taxPaise: 0 };
  const op = entry(data, 'payout', 'reserved', split);
  assert.equal(report(data).paise.pendingPayouts, 16000);
  entry(data, 'payout', 'failed', split, op);
  const view = report(data);
  assert.equal(view.counts.failedPayouts, 1);
  assert.equal(view.paise.hostPaid, 0);
  assert.equal(view.paise.hostUnreserved, 16000);
});
test('Require matching terms, source records and invoice credits', () => {
  for (const [name, field] of [['bookings','driverId'], ['chargingSessions','energyConsumedWh'],
    ['billingTerms','feeBps'], ['invoices','pricePerKWhPaise'], ['invoicePostings','platformCreditPaise']]) {
    const data = seed();
    data[name][0][field] = 1;
    conflict(data);
  }
});
test('Reject missing ledger links and stray records', () => {
  for (const name of Object.keys(financialSources).filter(n => n !== 'paymentSettlementJournal')) {
    const data = seed();
    data[name] = [];
    conflict(data);
  }
  const data = seed();
  data.invoicePostings.push({ ...data.invoicePostings[0], _id: id(), invoiceId: id() });
  conflict(data);
});
test('Pending, conflicting and unrelated events block final figures', () => {
  for (const change of [{ status: 'pending' }, { status: 'review' }, { account: 'test_othermerchant' },
    { orderId: key() }, { amountPaise: 10 }, { currency: 'USD' }, { mode: 'live' }]) {
    const data = seed();
    Object.assign(data.paymentEvents[0], change);
    conflict(data);
  }
});
test('Reject mismatched checkout, duplicate payment IDs and unbalanced captures', () => {
  for (const change of [{ clearingDebitPaise: 2 }, { receivableCreditPaise: 0 }, { attemptId: id() }]) {
    const data = seed();
    Object.assign(data.paymentCaptures[0], change);
    conflict(data);
  }
  const data = seed({ data: seed() });
  data.paymentCaptures[1].paymentId = data.paymentEvents[1].paymentId = data.paymentCaptures[0].paymentId;
  conflict(data);
});
test('Reject journal gaps, merchant mismatches and cross-host entries', () => {
  for (const change of [{ sequence: 2 }, { hostId: id() }, { account: 'test_othermerchant' },
    { captureId: id() }, { clearingCreditPaise: 10 }, { paymentId: key() }]) {
    const data = seed();
    entry(data, 'refund', 'reserved', lines);
    Object.assign(data.paymentSettlementJournal[0], change);
    conflict(data);
  }
});
test('Reject a settlement operation reused on a second invoice', () => {
  const data = seed({ data: seed() });
  const op = entry(data, 'refund', 'reserved', lines);
  entry(data, 'refund', 'reserved', lines, op, 1);
  conflict(data);
});
test('Reject unsafe total even if individual invoices fit', () => {
  conflict(seed({ data: seed({ large: true }), large: true }));
});
test('Missing or oversized collections cannot produce partial balances', () => {
  conflict({});
  conflict({ ...empty(), invoices: Array(rowLimit + 1).fill({}) });
});
test('Return only aggregate test balances without identifiers or account details', () => {
  const data = seed();
  data.invoices[0].memo = 'confidential';
  const view = report(data);
  assert.deepEqual(Object.keys(view).sort(), ['asOf', 'counts', 'currency', 'mode', 'paise']);
  assert.doesNotMatch(JSON.stringify(view), /confidential|test_|[a-f0-9]{24}|merchant|token|account|"(?:_?id|invoiceId|paymentId|hostId|driverId)"/i);
});
