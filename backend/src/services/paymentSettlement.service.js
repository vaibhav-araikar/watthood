import mongoose from 'mongoose';
import { Invoice, InvoicePosting, PaymentAttempt } from '../models/paymentFoundation.model.js';
import { PaymentCheckout, PaymentCapture, PaymentEvent } from '../models/paymentFlow.model.js';
import Journal from '../models/paymentSettlement.model.js';
import { buildTestAttempt, buildTestPosting } from '../utils/paymentBilling.js';
import { paymentCheck as check, simulateOrder } from '../utils/paymentSimulator.js';
import {
  compareStatement, isOperation, journalState, refundLines, sameLines, settlementRow
} from '../utils/paymentSettlement.js';

const db = mongoose.connection;
function oid(value) {
  check(typeof value === 'string' && /^[a-f0-9]{24}$/.test(value), 400);
  return new mongoose.Types.ObjectId(value);
}
const same = (a, b) => a != null && b != null && String(a) === String(b);
function match(row, expected) {
  return !!row && Object.entries(expected).every(([key, value]) =>
    row[key] instanceof mongoose.Types.ObjectId ? same(row[key], value) : row[key] === value);
}

// Internal simulator only. Statements and operation outcomes come from the trusted
// test harness. This service must never be exposed directly to client requests.
export async function createTestSettlement(account) {
  const name = db.name;
  function guard() {
    check(process.env.NODE_ENV === 'test' && db.readyState === 1 &&
      db.db.databaseName === name && /^wh_test_pay_[0-9a-f]{20}$/.test(name) &&
      typeof account === 'string' && /^test_[a-z0-9]{8,32}$/.test(account), 503);
  }
  guard();
  await Journal.createIndexes();

  async function transact(work) {
    for (let retry = 0; ; retry++) {
      guard();
      try {
        return await db.transaction(work, {
          readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }
        });
      } catch (error) {
        if (error.code !== 11000 || retry >= 2) throw error;
      }
    }
  }

  async function load(invoiceId, session) {
    const get = (model, query) => model.findOne(query).session(session).lean();
    const order = await get(PaymentCheckout, { account, invoiceId });
    check(order, 404);
    const capture = await get(PaymentCapture, { account, invoiceId });
    const invoice = await get(Invoice, { _id: invoiceId });
    check(capture && invoice);
    const posting = await get(InvoicePosting, { invoiceId });
    const attempt = await get(PaymentAttempt, { _id: order.attemptId });
    check(attempt && match(attempt, buildTestAttempt(invoice, attempt.operationId)) &&
      match(posting, buildTestPosting(invoice)));
    const expected = simulateOrder(account, attempt);
    check(match(order, expected) && match(capture, { ...expected, attemptId: order.attemptId,
      clearingDebitPaise: invoice.totalPaise, receivableCreditPaise: invoice.totalPaise }));
    const event = await get(PaymentEvent, { account, eventId: capture.eventId });
    check(match(event, { ...expected, status: 'applied', type: 'captured', paymentId: capture.paymentId }));
    const blocked = order.status !== 'captured' || Boolean(await PaymentEvent.exists({
      account, orderId: order.orderId, status: { $in: ['pending', 'review'] }
    }).session(session));
    const binding = { account, invoiceId, hostId: invoice.hostId, captureId: capture._id,
      paymentId: capture.paymentId, currency: 'INR', provider: 'fake', mode: 'test' };
    const entries = await Journal.find({ invoiceId }).sort({ sequence: 1 }).session(session).lean();
    check(entries.every(row => match(row, binding)));
    return { binding, order, invoice, capture, entries, blocked, state: journalState(invoice, entries) };
  }

  function reconcile(id, statement) {
    const invoiceId = oid(id);
    return transact(async session => {
      const { binding, capture, blocked, state } = await load(invoiceId, session);
      const differences = compareStatement(capture, binding.hostId, state, statement);
      const held = blocked || !!state.disputeId || !!state.pending || differences.length > 0;
      return { differences, held, pendingKind: state.pending?.kind ?? null, disputed: !!state.disputeId,
        refundedPaise: state.refundedPaise, paidPaise: state.paidPaise,
        remainingHostPaise: state.remaining.hostPaise };
    });
  }

  async function requirePayee(hostId, driverId, session) {
    const host = await db.db.collection('hosts').findOne({ _id: hostId, status: 'approved' }, { session });
    check(host?.userId instanceof mongoose.Types.ObjectId && !same(host.userId, driverId));
    const payee = await db.db.collection('testPayees').findOne({
      _id: hostId, userId: host.userId, account, verified: true, enabled: true, mode: 'test'
    }, { session });
    check(payee);
  }

  function change(id, operationId, kind, phase, lines, statement) {
    const invoiceId = oid(id);
    check(isOperation(operationId), 400);
    return transact(async session => {
      const { binding, invoice, order, capture, state, entries, blocked } = await load(invoiceId, session);
      const prior = entries.find(row => row.operationId === operationId && row.phase === phase);
      if (prior) {
        check(prior.kind === kind && (!lines || sameLines(prior, lines)));
        if (kind !== 'dispute') {
          const original = journalState(invoice, entries.slice(0, prior.sequence));
          check(compareStatement(capture, binding.hostId, original, statement).length === 0);
        }
        return { operationId, kind, phase, sequence: prior.sequence };
      }
      const existing = await Journal.findOne({ account, operationId }).session(session).lean();
      if (existing) check(same(existing.invoiceId, invoiceId) && existing.kind === kind);
      let split = lines;
      if (kind !== 'dispute') {
        check(!blocked);
        if (phase !== 'reserved') {
          check(state.pending?.operationId === operationId && state.pending.kind === kind);
          const { hostPaise, feePaise, taxPaise } = state.pending;
          split = { hostPaise, feePaise, taxPaise };
          check(statement?.operationId === operationId && statement.kind === kind &&
            statement.outcome === phase && sameLines(statement, split));
        } else if (kind === 'payout') {
          split = { hostPaise: state.remaining.hostPaise, feePaise: 0, taxPaise: 0 };
        }
      }
      const row = settlementRow(kind, phase, operationId, state.sequence + 1, split);
      const next = journalState(invoice, [...entries, row]);
      if (kind !== 'dispute') {
        check(compareStatement(capture, binding.hostId, next, statement).length === 0);
        if (kind === 'payout' && phase !== 'failed') {
          await requirePayee(binding.hostId, invoice.driverId, session);
        }
      }
      // Share a write with conflicting checkout reviews and other money operations.
      // A concurrent writer forces a new transaction snapshot before either can proceed.
      const lock = await PaymentCheckout.updateOne({ _id: order._id, account, status: order.status },
        { $inc: { __v: 1 } }, { session, timestamps: false });
      check(lock.modifiedCount === 1);
      await Journal.create([{ ...binding, ...row }], { session });
      return { operationId, kind, phase, sequence: row.sequence };
    });
  }

  return {
    reconcile,
    reserveRefund: (id, key, lines, statement) => change(id, key, 'refund', 'reserved', refundLines(lines), statement),
    reservePayout: (id, key, statement) => change(id, key, 'payout', 'reserved', undefined, statement),
    resolve: (id, key, receipt) => {
      check(['confirmed', 'failed'].includes(receipt?.outcome) && ['refund', 'payout'].includes(receipt.kind) &&
        receipt.operationId === key, 400);
      const lines = refundLines({ hostPaise: receipt.hostPaise, feePaise: receipt.feePaise, taxPaise: receipt.taxPaise });
      return change(id, key, receipt.kind, receipt.outcome, lines, receipt);
    },
    hold: (id, key) => change(id, key, 'dispute', 'held'),
    release: (id, key) => change(id, key, 'dispute', 'released')
  };
}
