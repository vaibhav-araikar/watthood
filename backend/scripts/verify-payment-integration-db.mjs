import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { createPaymentPreview } from './paymentPreviewData.mjs';
import { Invoice, InvoicePosting, PaymentAttempt } from '../src/models/paymentFoundation.model.js';
import { PaymentCapture, PaymentCheckout, PaymentEvent } from '../src/models/paymentFlow.model.js';
import Journal from '../src/models/paymentSettlement.model.js';
import { createTestSettlement } from '../src/services/paymentSettlement.service.js';
import { parseView, totals } from '../../frontend/src/pages/payments/paymentView.js';

const name = 'wh_test_pay_' + randomBytes(10).toString('hex');
const roles = ['driver', 'host', 'finance'];
const rejectsWith = status => error => error.status === status;
const byInvoice = (rows, id) => rows.filter(row => String(row.invoiceId) === String(id));
let stage = 'isolated connection';
let owned;
let preview;

async function readViews(paid) {
  const expected = {
    driver: paid ? [0, 82236, 4200] : [18816, 63420, 4200],
    host: [paid ? 53920 : 36000, 14400, 10000],
    finance: [paid ? 82236 : 63420, 14400, 4200]
  };
  const result = {};
  for (const role of roles) {
    stage = role + ' projection and totals';
    const raw = await preview.history(role);
    assert.deepEqual(Object.keys(raw).sort(), ['role', 'rows']);
    assert.equal(raw.role, role);
    const fields = ['id', 'station', 'date', 'wh', 'rate', 'electricity', 'refund', 'state'];
    if (role !== 'host') fields.push('fee', 'tax');
    if (role === 'finance') fields.push('payout');
    for (const row of raw.rows) assert.deepEqual(Object.keys(row).sort(), fields.sort());
    const view = parseView(raw);
    assert.deepEqual(view.rows.map(row => row.id), ['WH-10524','WH-10523','WH-10522','WH-10521','WH-10520']);
    assert.deepEqual(view.rows.map(row => row.state), role === 'host' ?
      [paid ? 'earned' : 'pending', 'settled', 'earned', 'hold', 'earned'] :
      [paid ? 'paid' : 'due', 'paid', 'partial', 'hold', 'paid']);
    assert.deepEqual(totals(view).map(([, amount]) => amount), expected[role]);
    result[role] = view.rows;
  }
  return result;
}

// Derive balances directly from stored postings and confirmed journal lines.
// A reservation alone must never count as a refund or payout.
async function reconcile(views, paid) {
  stage = 'invoice, journal and capture reconciliation';
  const [invoices, postings, attempts, orders, events, captures, entries] = await Promise.all(
    [Invoice, InvoicePosting, PaymentAttempt, PaymentCheckout, PaymentEvent, PaymentCapture, Journal]
      .map(model => model.find().sort({ _id: 1 }).lean())
  );
  assert.equal(invoices.length, 5);
  assert.equal(postings.length, 5);
  assert.equal(entries.length, 5);
  for (const rows of [attempts, orders, events, captures]) assert.equal(rows.length, paid ? 5 : 4);
  const seen = new Set();
  for (const [index, driver] of views.driver.entries()) {
    stage = 'reconciliation for ' + driver.id;
    const host = views.host[index];
    const finance = views.finance[index];
    const { payout, ...customer } = finance;
    assert.deepEqual(customer, driver);
    const matching = invoices.filter(x => x.energyConsumedWh === driver.wh);
    assert.equal(matching.length, 1);
    const [bill] = matching;
    const id = bill._id;
    seen.add(String(id));
    for (const field of ['station', 'date', 'wh', 'rate', 'electricity']) {
      assert.equal(host[field], driver[field]);
    }
    assert.equal(driver.rate, bill.pricePerKWhPaise);
    const posts = byInvoice(postings, id);
    assert.equal(posts.length, 1);
    const [post] = posts;
    const lines = [driver.electricity, driver.fee, driver.tax, driver.net + driver.refund];
    assert.deepEqual(lines, [bill.electricityCostPaise, bill.platformFeePaise, bill.feeTaxPaise, bill.totalPaise]);
    assert.deepEqual(lines, [post.hostCreditPaise, post.platformCreditPaise, post.taxCreditPaise, post.receivableDebitPaise]);
    const journal = byInvoice(entries, id);
    const confirmed = journal.filter(x => x.phase === 'confirmed');
    const refund = confirmed.filter(x => x.kind === 'refund');
    const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
    assert.equal(host.refund, sum(refund, 'hostPaise'));
    assert.equal(driver.refund, sum(refund, 'clearingCreditPaise'));
    assert.equal(payout, sum(confirmed.filter(x => x.kind === 'payout'), 'clearingCreditPaise'));
    assert.equal(host.state === 'hold', journal.some(x => x.phase === 'held'));
    const due = driver.state === 'due';
    for (const rows of [attempts, orders, captures]) assert.equal(byInvoice(rows, id).length, due ? 0 : 1);
    if (due) {
      assert.equal(journal.length, 0);
      continue;
    }
    const [capture] = byInvoice(captures, id);
    const [order] = byInvoice(orders, id);
    const [attempt] = byInvoice(attempts, id);
    const receipts = events.filter(event => event.eventId === capture.eventId);
    assert.equal(receipts.length, 1);
    const [event] = receipts;
    assert.equal(order.status, 'captured');
    assert.equal(event.status, 'applied');
    assert.equal(event.type, 'captured');
    assert.equal(event.paymentId, capture.paymentId);
    for (const row of [order, capture]) assert.equal(String(row.attemptId), String(attempt._id));
    for (const row of [order, capture, event]) {
      assert.equal(row.account, capture.account);
      assert.equal(row.orderId, capture.orderId);
    }
    for (const row of [attempt, order, event, capture]) {
      assert.equal(row.amountPaise, bill.totalPaise);
      assert.equal(row.mode, 'test');
      assert.equal(row.provider, 'fake');
      assert.equal(row.currency, 'INR');
    }
    assert.equal(capture.clearingDebitPaise, bill.totalPaise);
    assert.equal(capture.receivableCreditPaise, bill.totalPaise);
    for (const row of journal) {
      assert.equal(String(row.captureId), String(capture._id));
      assert.equal(row.paymentId, capture.paymentId);
      assert.equal(row.account, capture.account);
    }
    assert.equal(driver.net, capture.amountPaise - sum(confirmed, 'clearingCreditPaise') + payout);
  }
  assert.equal(seen.size, 5);
  return { invoices, postings, entries, captures, events, attempts, orders };
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  stage = 'test-only gates';
  process.env.NODE_ENV = 'production';
  try {
    await assert.rejects(createPaymentPreview(), rejectsWith(503));
    await assert.rejects(createTestSettlement('test_12345678'), rejectsWith(503));
  } finally { process.env.NODE_ENV = 'test'; }
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  stage = 'preview seed and access controls';
  preview = await createPaymentPreview();
  const target = 'WH-10524';
  await assert.rejects(preview.history('unknown'), rejectsWith(403));
  for (const role of ['finance', 'host']) await assert.rejects(preview.pay(role, target), rejectsWith(403));
  for (const id of ['WH-10523', 'WH-00000']) await assert.rejects(preview.pay('driver', id), rejectsWith(404));
  const before = await reconcile(await readViews(false), false);
  console.log('PASS: Test-only gates, role field restrictions and opening ledger balances');
  stage = 'concurrent payment';
  const responses = await Promise.all([preview.pay('driver', target), preview.pay('driver', target)]);
  const views = await readViews(true);
  for (const response of responses) assert.deepEqual(parseView(response).rows, views.driver);
  const after = await reconcile(views, true);
  for (const key of ['invoices', 'postings', 'entries']) assert.deepEqual(after[key], before[key]);
  stage = 'replay';
  assert.deepEqual(parseView(await preview.pay('driver', target)).rows, views.driver);
  assert.deepEqual(await reconcile(await readViews(true), true), after);
  console.log('PASS: Five invoices, one new capture, exact role totals and unchanged records after replay');
  stage = 'inconsistent order status';
  const result = await PaymentCheckout.updateOne({ amountPaise: 18816, status: 'captured' }, { $set: { status: 'review' } });
  assert.equal(result.modifiedCount, 1);
  for (const role of roles) await assert.rejects(preview.history(role), rejectsWith(409));
  await assert.rejects(preview.pay('driver', target), rejectsWith(409));
  assert.deepEqual(await PaymentCapture.find().sort({ _id: 1 }).lean(), after.captures);
  console.log('PASS: Conflicting order blocks all three views and repeat payment without recapture');
} catch (error) {
  console.error('FAIL: Payment integration at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary payment integration database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
