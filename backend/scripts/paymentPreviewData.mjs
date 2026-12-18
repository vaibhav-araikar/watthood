import mongoose from 'mongoose';
import { randomBytes, createHmac } from 'node:crypto';
import { paymentFixture } from './paymentFixture.mjs';
import { BillingTerms, Invoice } from '../src/models/paymentFoundation.model.js';
import { PaymentCapture, PaymentCheckout } from '../src/models/paymentFlow.model.js';
import Journal from '../src/models/paymentSettlement.model.js';
import { journalState } from '../src/utils/paymentSettlement.js';
import { createTestPaymentFlow } from '../src/services/paymentFlow.service.js';
import { createTestSettlement } from '../src/services/paymentSettlement.service.js';
import { paymentCheck } from '../src/utils/paymentSimulator.js';

const key = () => randomBytes(16).toString('hex');
const oid = value => new mongoose.Types.ObjectId(value);
const scenarios = [
  ['Cedar Court', 22400, 'due'],
  ['Orchard House', 18000, 'settled'],
  ['Fern Grove', 20000, 'partial'],
  ['Maple Terrace', 12500, 'hold'],
  ['Lakeview Villa', 30000, 'paid']
];

export async function createPaymentPreview() {
  const account = 'test_' + key();
  const secret = randomBytes(32);
  const flow = await createTestPaymentFlow({ account, secret });
  const settlement = await createTestSettlement(account);
  const driver = String(oid());
  const host = { _id: oid(), userId: oid(), status: 'approved' };
  const db = mongoose.connection.db;
  await db.collection('hosts').insertOne(host);
  await db.collection('testPayees').insertOne({ _id: host._id, userId: host.userId, account,
    mode: 'test', enabled: true, verified: true });
  const sessions = [];

  async function settleDemo(item) {
    const order = await flow.checkout(driver, item.invoiceId);
    const event = { ...order, mode: 'test', provider: 'fake', account, type: 'captured',
      paymentId: item.paymentId, eventId: item.eventId };
    const raw = Buffer.from(JSON.stringify(event));
    await flow.receive(raw, createHmac('sha256', secret).update(raw).digest('hex'));
    paymentCheck(await flow.processEvent(event.eventId) === 'applied');
    return { account, mode: 'test', provider: 'fake', currency: 'INR', paymentId: event.paymentId,
      orderId: order.orderId, hostId: String(host._id), capturedPaise: order.amountPaise,
      refundedPaise: 0, paidPaise: 0 };
  }

  async function seed([station, wh, scenario], index) {
    const { booking, session, terms } = paymentFixture();
    const start = new Date(Date.now() - (index * 3 + 1) * 86400000);
    booking.startsAt = start;
    session.checkedInAt = start;
    terms.acceptedAt = new Date(+start - 3600000);
    for (const row of [booking, session, terms]) {
      row.driverId = driver;
      row.hostId = String(host._id);
    }
    for (const row of [booking, session]) {
      for (const field of Object.keys(row)) {
        if (field === '_id' || field.endsWith('Id')) row[field] = oid(row[field]);
      }
    }
    session.energyConsumedWh = wh;
    session.electricityCostPaise = wh * 800 / 1000;
    await db.collection('bookings').insertOne(booking);
    await db.collection('chargingSessions').insertOne(session);
    await BillingTerms.create(terms);
    const { invoiceId } = await flow.issueInvoice(driver, String(session._id));
    const item = { id: 'WH-' + (10524 - index), invoiceId, date: start.toISOString(),
      station, paymentId: key(), eventId: key(), payable: scenario === 'due' };
    if (!item.payable) {
      const statement = await settleDemo(item);
      const op = key();
      if (scenario === 'settled') {
        await settlement.reservePayout(invoiceId, op, statement);
        await settlement.resolve(invoiceId, op, { ...statement, kind: 'payout', operationId: op,
          outcome: 'confirmed', hostPaise: session.electricityCostPaise, feePaise: 0, taxPaise: 0,
          paidPaise: session.electricityCostPaise });
      } else if (scenario === 'partial') {
        const lines = { hostPaise: 4000, feePaise: 200, taxPaise: 0 };
        await settlement.reserveRefund(invoiceId, op, lines, statement);
        await settlement.resolve(invoiceId, op, { ...statement, ...lines, operationId: op,
          outcome: 'confirmed', kind: 'refund', refundedPaise: 4200 });
      } else if (scenario === 'hold') await settlement.hold(invoiceId, op);
    }
    return item;
  }
  // Create source collections before parallel fixture insertion.
  await db.createCollection('bookings');
  await db.createCollection('chargingSessions');
  const seeded = await Promise.allSettled(scenarios.map(seed));
  for (const result of seeded) {
    if (result.status === 'rejected') throw result.reason;
    sessions.push(result.value);
  }

  async function history(role) {
    paymentCheck(['driver', 'host', 'finance'].includes(role), 403);
    return mongoose.connection.transaction(async tx => {
      const ids = sessions.map(row => oid(row.invoiceId));
      const invoices = await Invoice.find({ _id: { $in: ids }, driverId: driver, hostId: host._id,
        mode: 'test' }).session(tx).lean();
      const filter = { account, invoiceId: { $in: ids } };
      const captures = await PaymentCapture.find(filter).session(tx).lean();
      const orders = await PaymentCheckout.find(filter).session(tx).lean();
      const entries = await Journal.find(filter).sort({ sequence: 1 }).session(tx).lean();
      const rows = sessions.map(({ invoiceId, id, station, date }) => {
        const belongs = row => String(row.invoiceId) === invoiceId;
        const invoice = invoices.find(x => String(x._id) === invoiceId);
        paymentCheck(invoice);
        const paid = captures.find(belongs);
        const order = orders.find(belongs);
        const state = journalState(invoice, entries.filter(belongs));
        paymentCheck(!paid || (paid.amountPaise === invoice.totalPaise && order?.status === 'captured'));
        paymentCheck(paid || !order || order.status === 'ready');
        const base = { id, station, date, wh: invoice.energyConsumedWh, rate: invoice.pricePerKWhPaise,
          electricity: invoice.electricityCostPaise };
        if (role === 'host') {
          return { ...base, refund: base.electricity - state.remaining.hostPaise - state.paidPaise,
            state: !paid ? 'pending' : state.disputeId ? 'hold' : state.paidPaise ? 'settled' :
              state.remaining.hostPaise === 0 ? 'refunded' : 'earned' };
        }
        return { ...base, fee: invoice.platformFeePaise, tax: invoice.feeTaxPaise,
          refund: state.refundedPaise, ...(role === 'finance' ? { payout: state.paidPaise } : {}),
          state: !paid ? 'due' : state.disputeId ? 'hold' : state.refundedPaise === invoice.totalPaise ?
            'refunded' : state.refundedPaise ? 'partial' : 'paid' };
      });
      return { role, rows };
    }, { readConcern: { level: 'snapshot' } });
  }

  let inFlight;
  async function pay(role, id) {
    paymentCheck(role === 'driver', 403);
    const item = sessions.find(x => x.id === id && x.payable);
    paymentCheck(item, 404);
    if (!inFlight) {
      inFlight = (async () => {
        const capture = await PaymentCapture.findOne({ account, invoiceId: item.invoiceId }).lean();
        if (!capture) await settleDemo(item);
        else paymentCheck(capture.paymentId === item.paymentId);
      })().finally(() => { inFlight = undefined; });
    }
    await inFlight;
    return history(role);
  }
  return { history, pay };
}
