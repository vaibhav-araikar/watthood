import { buildTestInvoice, buildTestPosting, buildTestAttempt } from './paymentBilling.js';
import { simulateOrder } from './paymentSimulator.js';
import { isOperation, journalState, lineTotal } from './paymentSettlement.js';
import { validCaseId } from './disputeIntake.js';
import { rowLimit } from './adminAnalytics.js';

const links = 'driverId hostId chargerId currency pricePerKWhPaise';
const terms = links + ' mode bookingId policyVersion acceptedAt feeBps testFeeTaxBps';
const payment = 'mode provider currency account orderId amountPaise';
export const financialSources = Object.freeze({
  bookings: links + ' vehicleId status startsAt',
  chargingSessions: links + ' vehicleId status checkedInAt bookingId platformFeePaise energyConsumedWh electricityCostPaise initialReadingId finalReadingId',
  billingTerms: terms,
  invoices: terms + ' sessionId termsId energyConsumedWh electricityCostPaise platformFeePaise feeTaxPaise totalPaise',
  invoicePostings: 'invoiceId mode currency kind receivableDebitPaise hostCreditPaise platformCreditPaise taxCreditPaise',
  paymentAttempts: 'invoiceId mode provider currency operationId amountPaise',
  paymentCheckouts: payment + ' invoiceId attemptId status',
  paymentEvents: payment + ' eventId paymentId type status',
  paymentCaptures: payment + ' invoiceId attemptId paymentId eventId clearingDebitPaise receivableCreditPaise',
  paymentSettlementJournal: 'invoiceId captureId hostId mode provider currency account paymentId operationId sequence kind phase hostPaise feePaise taxPaise clearingCreditPaise'
});

export function financeEnabled(env, name) {
  return env?.NODE_ENV === 'test' && env.ADMIN_FINANCE_TEST_ENABLED === 'true' &&
    typeof name === 'string' && /^wh_test_pay_[0-9a-f]{20}$/.test(name);
}
export const simulatorAccount = value => typeof value === 'string' && /^test_[a-z0-9]{8,32}$/.test(value);

function requireMatch(ok) {
  if (!ok) throw new Error('Inconsistent simulator ledger');
}
function id(value) {
  requireMatch(validCaseId(value));
  return String(value).toLowerCase();
}
function unique(rows, field = '_id', format = id) {
  const map = new Map();
  for (const row of rows) {
    const key = format(row[field]);
    requireMatch(!map.has(key));
    map.set(key, row);
  }
  return map;
}
function key(value) {
  requireMatch(isOperation(value));
  return value;
}
function match(row, expected) {
  requireMatch(row && expected);
  for (const [field, value] of Object.entries(expected)) {
    const actual = row[field];
    if (value instanceof Date) requireMatch(actual instanceof Date && +actual === +value);
    else if (typeof value === 'string' && /^[a-f0-9]{24}$/.test(value) && field.endsWith('Id')) {
      requireMatch(id(actual) === value);
    } else requireMatch(actual === value);
  }
}
function add(totals, field, amount) {
  requireMatch(Number.isSafeInteger(amount) && amount >= 0 && Number.isSafeInteger(totals[field] + amount));
  totals[field] += amount;
}

function reconcile(data, account, asOf) {
  requireMatch(simulatorAccount(account) && asOf instanceof Date && Number.isFinite(+asOf));
  for (const name of Object.keys(financialSources)) {
    requireMatch(Array.isArray(data[name]) && data[name].length <= rowLimit);
    unique(data[name]);
  }
  const bookings = unique(data.bookings), sessions = unique(data.chargingSessions), terms = unique(data.billingTerms);
  const invoices = unique(data.invoices);
  for (const field of ['bookingId', 'sessionId', 'termsId']) unique(data.invoices, field);
  const postings = unique(data.invoicePostings, 'invoiceId');
  const attempts = unique(data.paymentAttempts, 'invoiceId');
  const orders = unique(data.paymentCheckouts, 'invoiceId');
  const captures = unique(data.paymentCaptures, 'invoiceId');
  for (const map of [postings, attempts, orders, captures]) {
    for (const ref of map.keys()) requireMatch(invoices.has(ref));
  }
  unique(data.paymentAttempts, 'operationId', key);
  unique(data.paymentCaptures, 'paymentId', key);
  const byOrder = unique(data.paymentCheckouts, 'orderId', key);
  const events = unique(data.paymentEvents, 'eventId', key);
  for (const event of events.values()) {
    const order = byOrder.get(key(event.orderId));
    requireMatch(order && isOperation(event.paymentId));
    match(event, { account, currency: 'INR', provider: 'fake', mode: 'test', amountPaise: order.amountPaise });
    // Unprocessed or disputed events make a final balance unsafe to present.
    if (event.type === 'authorized' && event.status === 'observed') continue;
    requireMatch(event.type === 'captured' && ['applied', 'duplicate'].includes(event.status));
    const capture = captures.get(id(order.invoiceId));
    requireMatch(capture && capture.paymentId === event.paymentId &&
      (event.status === 'applied') === (capture.eventId === event.eventId));
  }

  const journal = new Map(), operations = new Map();
  for (const row of data.paymentSettlementJournal) {
    const ref = id(row.invoiceId), capture = captures.get(ref);
    requireMatch(capture && id(row.captureId) === id(capture._id) && id(row.hostId) === id(invoices.get(ref).hostId));
    match(row, { account, mode: 'test', currency: 'INR', provider: 'fake', paymentId: capture.paymentId });
    key(row.operationId);
    if (operations.has(row.operationId)) requireMatch(operations.get(row.operationId) === ref);
    operations.set(row.operationId, ref);
    if (!journal.has(ref)) journal.set(ref, []);
    journal.get(ref).push(row);
  }

  const counts = { invoices: invoices.size, zeroBalance: 0, unpaid: 0, captured: 0, fullyRefunded: 0,
    held: 0, pendingRefunds: 0, pendingPayouts: 0, failedRefunds: 0, failedPayouts: 0 };
  const paise = { billed: 0, due: 0, grossCaptured: 0, refunded: 0, netCollected: 0,
    hostEarnings: 0, hostPaid: 0, hostOutstanding: 0, hostOnHold: 0, hostReserved: 0, hostUnreserved: 0,
    platformFees: 0, feeTax: 0, pendingRefunds: 0, pendingPayouts: 0, clearingBalance: 0 };

  for (const [ref, bill] of invoices) {
    const draft = buildTestInvoice(bookings.get(id(bill.bookingId)), sessions.get(id(bill.sessionId)),
      terms.get(id(bill.termsId)));
    match(bill, draft);
    const posting = postings.get(ref), attempt = attempts.get(ref), order = orders.get(ref), capture = captures.get(ref);
    add(paise, 'billed', bill.totalPaise);
    if (bill.totalPaise === 0) {
      requireMatch(!posting && !attempt && !order && !capture);
      counts.zeroBalance++;
      continue;
    }
    match(posting, buildTestPosting(bill));
    requireMatch(Boolean(order) === Boolean(attempt));
    if (order) {
      match(attempt, buildTestAttempt(bill, attempt.operationId));
      match(order, { ...simulateOrder(account, attempt), attemptId: id(attempt._id),
        status: capture ? 'captured' : 'ready' });
    }
    if (!capture) {
      counts.unpaid++;
      add(paise, 'due', bill.totalPaise);
      continue;
    }
    requireMatch(order);
    const expected = simulateOrder(account, attempt);
    match(capture, { ...expected, attemptId: id(attempt._id), clearingDebitPaise: bill.totalPaise,
      receivableCreditPaise: bill.totalPaise });
    match(events.get(key(capture.eventId)), { ...expected, paymentId: capture.paymentId, type: 'captured', status: 'applied' });
    const entries = (journal.get(ref) ?? []).sort((a,b) => a.sequence - b.sequence);
    const state = journalState(bill, entries);
    counts.captured++;
    if (state.refundedPaise === bill.totalPaise) counts.fullyRefunded++;
    if (state.disputeId) counts.held++;
    for (const entry of entries) {
      if (entry.phase === 'failed') counts[entry.kind === 'refund' ? 'failedRefunds' : 'failedPayouts']++;
    }
    if (state.pending) {
      const field = state.pending.kind === 'refund' ? 'pendingRefunds' : 'pendingPayouts';
      counts[field]++;
      add(paise, field, lineTotal(state.pending));
    }
    const { hostPaise, feePaise, taxPaise } = state.remaining;
    add(paise, 'grossCaptured', capture.amountPaise);
    add(paise, 'refunded', state.refundedPaise);
    add(paise, 'netCollected', capture.amountPaise - state.refundedPaise);
    add(paise, 'hostPaid', state.paidPaise);
    add(paise, 'hostOutstanding', hostPaise);
    add(paise, 'hostEarnings', hostPaise + state.paidPaise);
    add(paise, 'platformFees', feePaise);
    add(paise, 'feeTax', taxPaise);
    add(paise, 'clearingBalance', lineTotal(state.remaining));
    // A dispute can arrive after a reservation. Classify that balance only once.
    if (state.disputeId) add(paise, 'hostOnHold', hostPaise);
    else {
      const reserved = state.pending?.hostPaise ?? 0;
      add(paise, 'hostReserved', reserved);
      add(paise, 'hostUnreserved', hostPaise - reserved);
    }
  }
  requireMatch(paise.billed === paise.grossCaptured + paise.due &&
    paise.grossCaptured === paise.netCollected + paise.refunded &&
    paise.netCollected === paise.hostEarnings + paise.platformFees + paise.feeTax &&
    paise.netCollected === paise.clearingBalance + paise.hostPaid &&
    paise.hostOutstanding === paise.hostOnHold + paise.hostReserved + paise.hostUnreserved);
  return { asOf: asOf.toISOString(), currency: 'INR', mode: 'test', counts, paise };
}

export function buildFinancialSnapshot(data, account, asOf) {
  try { return reconcile(data, account, asOf); }
  catch { throw Object.assign(new Error('Financial reconciliation unavailable'), { status: 409 }); }
}
