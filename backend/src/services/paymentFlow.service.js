import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { Invoice, BillingTerms, PaymentAttempt, InvoicePosting } from '../models/paymentFoundation.model.js';
import { PaymentCheckout, PaymentEvent, PaymentCapture } from '../models/paymentFlow.model.js';
import { buildTestInvoice, buildTestPosting, buildTestAttempt } from '../utils/paymentBilling.js';
import { paymentCheck, simulateOrder, checkSimulatorConfig, verifySimulatedEvent } from '../utils/paymentSimulator.js';

const db = mongoose.connection;
function asId(value) {
  paymentCheck(typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value), 400);
  return new mongoose.Types.ObjectId(value);
}
function matches(row, expected) {
  return !!row && Object.entries(expected).every(([field, value]) => {
    const actual = row[field];
    if (value instanceof Date) return actual instanceof Date && +actual === +value;
    if (actual instanceof mongoose.Types.ObjectId) return String(actual) === String(value);
    return actual === value;
  });
}
async function insert(Model, data, session) {
  const [row] = await Model.create([data], { session });
  return row;
}
function guard(name) {
  paymentCheck(process.env.NODE_ENV === 'test' && db.readyState === 1 &&
    db.db.databaseName === name && /^wh_test_pay_[0-9a-f]{20}$/.test(name), 503);
}

// This factory is available only in an isolated simulator database.
// Caller supplies a driver ID from authenticated server context, never from a request body.
export async function createTestPaymentFlow({ account, secret }) {
  const name = db.name;
  guard(name);
  checkSimulatorConfig(account, secret);
  const signingKey = Buffer.from(secret);
  for (const Model of [BillingTerms, Invoice, InvoicePosting, PaymentAttempt,
    PaymentCheckout, PaymentEvent, PaymentCapture]) {
    await Model.createIndexes();
  }

  async function atomic(work) {
    // A competing transaction may have committed the unique key first.
    // Re-read in a fresh transaction and compare the persisted business record.
    for (let retry = 0; ; retry++) {
      guard(name);
      try {
        return await db.transaction(work, {
          readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary'
        });
      } catch (error) {
        if (error.code !== 11000 || retry >= 2) throw error;
      }
    }
  }

  async function loadDraft(sessionId, driverId, session) {
    const charging = await db.db.collection('chargingSessions').findOne(
      { _id: sessionId, driverId, status: 'completed' }, { session });
    paymentCheck(charging, 404);
    const booking = await db.db.collection('bookings').findOne(
      { _id: charging.bookingId, driverId, status: 'completed' }, { session });
    const terms = await BillingTerms.findOne({ bookingId: charging.bookingId, driverId }).session(session).lean();
    paymentCheck(booking && terms);
    return buildTestInvoice(booking, charging, terms);
  }

  async function verifyPosting(invoice, session) {
    const expected = buildTestPosting(invoice);
    const actual = await InvoicePosting.findOne({ invoiceId: invoice._id }).session(session).lean();
    paymentCheck(expected ? matches(actual, expected) : !actual);
  }

  function issueInvoice(driver, chargingId) {
    const driverId = asId(driver);
    const sessionId = asId(chargingId);
    return atomic(async session => {
      const draft = await loadDraft(sessionId, driverId, session);
      let invoice = await Invoice.findOne({ sessionId }).session(session).lean();
      if (invoice) {
        paymentCheck(matches(invoice, draft));
        await verifyPosting(invoice, session);
      } else {
        invoice = await insert(Invoice, draft, session);
        const posting = buildTestPosting(invoice);
        if (posting) await insert(InvoicePosting, posting, session);
      }
      return { invoiceId: String(invoice._id), totalPaise: invoice.totalPaise, currency: invoice.currency };
    });
  }

  async function linkedAttempt(checkout, invoice, session) {
    const row = await PaymentAttempt.findById(checkout.attemptId).session(session).lean();
    paymentCheck(row && matches(row, buildTestAttempt(invoice, row.operationId)) &&
      matches(checkout, simulateOrder(account, row)));
  }

  function checkout(driver, id) {
    const driverId = asId(driver);
    const invoiceId = asId(id);
    const operationId = randomBytes(16).toString('hex');
    return atomic(async session => {
      const invoice = await Invoice.findOne({ _id: invoiceId, driverId }).session(session).lean();
      paymentCheck(invoice, 404);
      paymentCheck(invoice.totalPaise > 0);
      paymentCheck(matches(invoice, await loadDraft(invoice.sessionId, driverId, session)));
      await verifyPosting(invoice, session);
      const previous = await PaymentCheckout.findOne({ invoiceId }).session(session).lean();
      paymentCheck(!(await PaymentCapture.exists({ invoiceId }).session(session)));
      if (previous) {
        paymentCheck(previous.status === 'ready' && previous.account === account);
        await linkedAttempt(previous, invoice, session);
        return { orderId: previous.orderId, amountPaise: invoice.totalPaise, currency: 'INR' };
      }
      paymentCheck(!(await PaymentAttempt.exists({ invoiceId }).session(session)));
      const attempt = await insert(PaymentAttempt, buildTestAttempt(invoice, operationId), session);
      // The simulator is a pure calculation. A future network call must run outside this transaction.
      const order = simulateOrder(account, attempt);
      await insert(PaymentCheckout, { ...order, invoiceId, attemptId: attempt._id, status: 'ready' }, session);
      return { orderId: order.orderId, amountPaise: order.amountPaise, currency: order.currency };
    });
  }

  function receive(raw, signature) {
    const parsed = verifySimulatedEvent(raw, signature, account, signingKey);
    return atomic(async session => {
      const existing = await PaymentEvent.findOne({ account, eventId: parsed.eventId }).session(session).lean();
      if (existing) paymentCheck(existing.digest === parsed.digest);
      else await insert(PaymentEvent, { ...parsed, status: 'pending' }, session);
      return parsed.eventId;
    });
  }

  function processEvent(eventId) {
    paymentCheck(typeof eventId === 'string' && /^[a-f0-9]{32}$/.test(eventId), 400);
    return atomic(async session => {
      const event = await PaymentEvent.findOne({ account, eventId }).session(session);
      paymentCheck(event, 404);
      if (event.status !== 'pending') return event.status;
      const order = await PaymentCheckout.findOne({ account, orderId: event.orderId }).session(session);
      async function finish(status) {
        if (order && status === 'review' && order.status !== 'review') {
          order.status = 'review';
          await order.save({ session });
        }
        event.status = status;
        await event.save({ session });
        return status;
      }
      if (!order || order.status === 'review' || order.amountPaise !== event.amountPaise ||
        order.currency !== event.currency) return finish('review');
      const { invoiceId, attemptId } = order;
      const invoice = await Invoice.findById(invoiceId).session(session).lean();
      if (!invoice || invoice.totalPaise !== event.amountPaise) return finish('review');
      await linkedAttempt(order, invoice, session);
      await verifyPosting(invoice, session);
      if (event.type === 'authorized') return finish('observed');

      const previous = await PaymentCapture.findOne({ invoiceId }).session(session).lean();
      if (previous) {
        const replay = order.status === 'captured' && matches(previous, {
          account, paymentId: event.paymentId, orderId: event.orderId, amountPaise: event.amountPaise,
          currency: event.currency, attemptId
        });
        return finish(replay ? 'duplicate' : 'review');
      }
      if (order.status !== 'ready' ||
        await PaymentCapture.exists({ account, paymentId: event.paymentId }).session(session)) {
        return finish('review');
      }
      const { mode, provider, currency, amountPaise, orderId, paymentId } = event;
      await insert(PaymentCapture, {
        mode, provider, account, invoiceId, attemptId, eventId, currency, orderId, paymentId,
        amountPaise, clearingDebitPaise: amountPaise, receivableCreditPaise: amountPaise
      }, session);
      order.status = 'captured';
      await order.save({ session });
      return finish('applied');
    });
  }

  async function drainPending(limit = 25) {
    guard(name);
    paymentCheck(Number.isInteger(limit) && limit >= 1 && limit <= 100, 400);
    const rows = await PaymentEvent.find({ account, status: 'pending' }).sort({ createdAt: 1, _id: 1 })
      .select('eventId').limit(limit).lean();
    const results = [];
    for (const row of rows) {
      try { results.push(await processEvent(row.eventId)); }
      catch { results.push('retry'); }
    }
    return results;
  }
  return { issueInvoice, checkout, receive, processEvent, drainPending };
}
