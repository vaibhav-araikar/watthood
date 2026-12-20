import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { createPaymentPreview } from './paymentPreviewData.mjs';
import { parseView, totals } from '../../frontend/src/pages/payments/paymentView.js';
import { createTestSettlement } from '../src/services/paymentSettlement.service.js';
import { getTestFinancialSnapshot as snapshot, getTestOperationsSnapshot } from '../src/services/adminAnalytics.service.js';
import { financialSources } from '../src/utils/financialAnalytics.js';

const oid = () => new mongoose.Types.ObjectId();
const key = () => randomBytes(16).toString('hex');
const name = 'wh_test_pay_' + randomBytes(10).toString('hex');
const saved = process.env.ADMIN_FINANCE_TEST_ENABLED;
let owned, stage = 'isolated replica set';
async function denied(label, auth, status, check, code) {
  stage = label;
  let error;
  try { await snapshot(auth); } catch (failure) { error = failure; }
  if (!error || error.status !== status || error.check !== check || (code && error.dbCode !== code)) {
    if (error) throw error;
    throw new Error('Unexpected success');
  }
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  delete process.env.ADMIN_FINANCE_TEST_ENABLED;
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  const table = source => db.collection(source);
  const audit = table('testAnalyticsAccess');
  const scope = table('testFinanceScope');
  const grants = table('testAnalyticsGrants');
  const logCount = () => audit.countDocuments();
  async function ledger() {
    const data = {};
    for (const source of Object.keys(financialSources)) data[source] = await table(source).find().sort({ _id: 1 }).toArray();
    return data;
  }
  stage = 'seed the payment simulator';
  const preview = await createPaymentPreview();
  const { account } = await table('paymentCheckouts').findOne({});
  async function login(role) {
    const adminId = oid(), sessionId = oid();
    await table('admins').insertOne({ _id: adminId, status: 'active', role });
    await table('adminSessions').insertOne({ _id: sessionId, adminId, revokedAt: null,
      expiresAt: new Date(Date.now() + 1800000) });
    await grants.insertOne({ _id: adminId, role, permission: 'analytics:read', enabled: true, financeAccount: account });
    return { admin: { id: String(adminId) }, sessionId: String(sessionId) };
  }
  const analyst = await login('analyst'), supervisor = await login('super_admin'), support = await login('support_admin');
  const analystId = new mongoose.Types.ObjectId(analyst.admin.id);
  await denied('activation gate', analyst, 503, 'activation');
  process.env.ADMIN_FINANCE_TEST_ENABLED = 'true';
  await assert.rejects(getTestOperationsSnapshot(analyst), { status: 503 });
  await db.createCollection('testAnalyticsAccess');
  await denied('unprovisioned scope', analyst, 503, 'missing-collection');
  stage = 'bind synthetic merchant';
  await scope.insertOne({ _id: 'merchant', account });
  await denied('mismatched login', { ...analyst, sessionId: supervisor.sessionId }, 401, 'login');
  await denied('forged admin role', { ...support, admin: { ...support.admin, role: 'super_admin' } }, 403, 'permission');
  await grants.updateOne({ _id: analystId }, { $unset: { financeAccount: 1 } });
  await denied('operations-only grant', analyst, 403, 'grant');
  await grants.updateOne({ _id: analystId }, { $set: { financeAccount: 'test_' + key() } });
  await denied('different merchant', analyst, 403, 'grant');
  await grants.updateOne({ _id: analystId }, { $set: { financeAccount: account } });
  await scope.insertOne({ _id: 'another', account });
  await denied('ambiguous merchant', analyst, 503, 'merchant');
  await scope.deleteOne({ _id: 'another' });
  assert.equal(await logCount(), 0);
  console.log('PASS: Separate finance activation, login, role and explicit merchant-bound grants');

  async function compare(view, paid) {
    const p = view.paise;
    assert.deepEqual(Object.keys(view).sort(), ['asOf','counts','currency','mode','paise']);
    assert.equal(view.mode, 'test');
    assert.equal(view.currency, 'INR');
    assert.doesNotMatch(JSON.stringify(view), /test_|[0-9a-f]{24}|userId|driverId|hostId|email|secret|digest|token/i);
    assert.deepEqual(view.counts, { invoices: 5, unpaid: paid ? 0 : 1, captured: paid ? 5 : 4,
      zeroBalance: 0, fullyRefunded: 0, held: 1, pendingRefunds: 0, pendingPayouts: 0, failedRefunds: 0, failedPayouts: 0 });
    assert.deepEqual(p, {
      billed: 86436, due: paid ? 0 : 18816, grossCaptured: paid ? 86436 : 67620, refunded: 4200,
      netCollected: paid ? 82236 : 63420, hostEarnings: paid ? 78320 : 60400, hostPaid: 14400,
      hostOutstanding: paid ? 63920 : 46000, hostOnHold: 10000, hostReserved: 0, hostUnreserved: paid ? 53920 : 36000,
      platformFees: paid ? 3916 : 3020, feeTax: 0, pendingRefunds: 0, pendingPayouts: 0,
      clearingBalance: paid ? 67836 : 49020
    });
    for (const [role, amounts] of Object.entries({
      driver: [p.due, p.netCollected, p.refunded], host: [p.hostUnreserved, p.hostPaid, p.hostOnHold],
      finance: [p.netCollected, p.hostPaid, p.refunded]
    })) {
      const summary = totals(parseView(await preview.history(role)));
      assert.deepEqual(summary.map(([, amount]) => amount), amounts);
    }
  }
  stage = 'opening balances and cross-role reconciliation';
  const start = await ledger();
  const [first, second] = await Promise.all([snapshot(analyst), snapshot(supervisor)]);
  await compare(first, false);
  assert.deepEqual({ ...first, asOf: second.asOf }, second);
  assert.deepEqual(await ledger(), start);
  stage = 'concurrent capture and replay';
  const pay = () => preview.pay('driver', 'WH-10524');
  await Promise.all([pay(), pay()]);
  const captured = await ledger();
  assert.equal(captured.paymentCaptures.length, 5);
  await compare(await snapshot(analyst), true);
  await pay();
  await compare(await snapshot(supervisor), true);
  assert.deepEqual(await ledger(), captured);
  assert.equal(await logCount(), 4);
  const logs = await audit.find().toArray();
  for (const log of logs) {
    assert.equal(log.action, 'analytics.finance.read');
    assert.deepEqual(Object.keys(log).sort(), ['_id','action','adminId','asOf','role','sessionId']);
  }
  console.log('PASS: Five invoices, all three preview totals, concurrent capture, replay and unchanged financial records');

  stage = 'reserve simulated refund';
  const capture = captured.paymentCaptures.find(c => c.amountPaise === 18816);
  const invoiceId = String(capture.invoiceId);
  const bill = captured.invoices.find(row => String(row._id) === invoiceId);
  const service = await createTestSettlement(account);
  const statement = { account, mode: 'test', provider: 'fake', currency: 'INR', hostId: String(bill.hostId),
    orderId: capture.orderId, paymentId: capture.paymentId, capturedPaise: capture.amountPaise, refundedPaise: 0, paidPaise: 0 };
  const operation = key(), split = { hostPaise: 1000, feePaise: 50, taxPaise: 0 };
  await service.reserveRefund(invoiceId, operation, split, statement);
  const reserved = await snapshot(analyst);
  assert.equal(reserved.paise.pendingRefunds, 1050);
  assert.equal(reserved.paise.hostReserved, 1000);
  assert.equal(reserved.paise.refunded, 4200);
  assert.equal(reserved.paise.netCollected, 82236);
  stage = 'fail refund and release reservation';
  await service.resolve(invoiceId, operation, { ...statement, ...split, kind: 'refund', operationId: operation, outcome: 'failed' });
  const failed = await snapshot(analyst);
  assert.equal(failed.counts.failedRefunds, 1);
  assert.equal(failed.paise.pendingRefunds, 0);
  assert.equal(failed.paise.hostUnreserved, 53920);
  stage = 'confirm full remaining host payout';
  const transfer = key();
  await service.reservePayout(invoiceId, transfer, statement);
  const pending = await snapshot(analyst);
  assert.equal(pending.paise.pendingPayouts, 17920);
  assert.equal(pending.paise.hostPaid, 14400);
  await service.resolve(invoiceId, transfer, { ...statement, kind: 'payout', operationId: transfer, outcome: 'confirmed',
    paidPaise: 17920, hostPaise: 17920, feePaise: 0, taxPaise: 0 });
  const settled = await snapshot(analyst);
  assert.equal(settled.paise.hostPaid, 32320);
  assert.equal(settled.paise.hostOutstanding, 46000);
  assert.equal(settled.paise.clearingBalance, 49916);
  assert.equal(settled.paise.netCollected, 82236);
  assert.equal(settled.paise.platformFees, 3916);
  console.log('PASS: Reserved and failed refunds, pending and confirmed payouts, host balances and fee revenue');

  stage = 'reject inconsistent ledger';
  const count = await logCount();
  const baseline = await ledger();
  for (const [collection, field, value] of [
    ['invoicePostings','hostCreditPaise',0], ['paymentCheckouts','status','review'],
    ['paymentCaptures','clearingDebitPaise',1], ['paymentEvents','status','pending'],
    ['paymentSettlementJournal','account','test_' + key()], ['paymentSettlementJournal','sequence',99]
  ]) {
    const record = baseline[collection][0];
    await table(collection).updateOne({ _id: record._id }, { $set: { [field]: value } });
    await denied('inconsistent ' + collection + ' ' + field, analyst, 409, 'reconciliation');
    await table(collection).updateOne({ _id: record._id }, { $set: { [field]: record[field] } });
  }
  assert.equal(await logCount(), count);
  assert.deepEqual(await ledger(), baseline);
  stage = 'force audit rollback';
  const probe = await login('analyst');
  const probeId = new mongoose.Types.ObjectId(probe.admin.id);
  const guard = () => grants.findOne({ _id: probeId });
  await snapshot(probe);
  const previous = await guard();
  const uniqueAudit = await audit.createIndex({ adminId: 1 }, { unique: true,
    partialFilterExpression: { adminId: probeId }, name: 'force_one_snapshot' });
  await denied('blocked audit insert', probe, 503, 'audit-insert', 11000);
  assert.deepEqual(await guard(), previous);
  assert.equal(await logCount(), count + 1);
  await audit.dropIndex(uniqueAudit);
  assert.deepEqual((await snapshot(probe)).paise, settled.paise);
  await grants.updateOne({ _id: probeId }, { $set: { enabled: false } });
  await denied('revoked finance grant', probe, 403, 'grant');
  await table('adminSessions').updateOne({ _id: new mongoose.Types.ObjectId(analyst.sessionId) }, { $set: { revokedAt: new Date() } });
  await denied('revoked admin login', analyst, 401, 'login');
  process.env.ADMIN_FINANCE_TEST_ENABLED = 'false';
  await denied('runtime deactivation', supervisor, 503, 'activation');
  assert.equal(await logCount(), count + 2);
  assert.deepEqual(await ledger(), baseline);
  console.log('PASS: Conflicts suppress financial totals, audit rollback, recovery, revocation and shutdown');
} catch (error) {
  const check = /^[a-zA-Z-]{1,50}$/.test(error?.check ?? '') ? error.check : 'verification';
  const code = error?.dbCode ?? error?.code;
  console.error('FAIL: Financial analytics at ' + stage + ' (' + check +
    (Number.isSafeInteger(error?.status) ? ', status=' + error.status : '') +
    (Number.isSafeInteger(code) ? ', dbCode=' + code : '') + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary financial analytics database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally {
    if (saved === undefined) delete process.env.ADMIN_FINANCE_TEST_ENABLED;
    else process.env.ADMIN_FINANCE_TEST_ENABLED = saved;
    await mongoose.disconnect();
  }
}
