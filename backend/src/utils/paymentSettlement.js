import { paymentCheck as check } from './paymentSimulator.js';

const fields = ['hostPaise', 'feePaise', 'taxPaise'];
const empty = () => ({ hostPaise: 0, feePaise: 0, taxPaise: 0 });
export const isOperation = x => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x);

export function lineTotal(lines) {
  let total = 0n;
  for (const key of fields) {
    const value = lines?.[key];
    check(Number.isSafeInteger(value) && value >= 0, 400);
    total += BigInt(value);
  }
  check(total <= BigInt(Number.MAX_SAFE_INTEGER), 400);
  return Number(total);
}

// An operator provides an explicit test split. No production tax or refund rule is implied.
export function refundLines(input) {
  check(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).length === fields.length && fields.every(key => Object.hasOwn(input, key)), 400);
  check(lineTotal(input) > 0, 400);
  return { hostPaise: input.hostPaise, feePaise: input.feePaise, taxPaise: input.taxPaise };
}

export function sameLines(a, b) {
  return fields.every(key => a[key] === b[key]);
}

export function journalState(invoice, entries) {
  const remaining = { hostPaise: invoice.electricityCostPaise,
    feePaise: invoice.platformFeePaise, taxPaise: invoice.feeTaxPaise };
  check(lineTotal(remaining) === invoice.totalPaise && invoice.totalPaise > 0);
  let pending = null;
  let disputeId = null;
  let refundedPaise = 0;
  let paidPaise = 0;
  let sequence = 0;
  const used = new Set();
  for (const row of entries) {
    const { kind, phase, operationId } = row;
    check(row.sequence === ++sequence && isOperation(operationId));
    const total = lineTotal(row);
    check(row.clearingCreditPaise === (phase === 'confirmed' ? total : 0));
    if (phase === 'reserved' || phase === 'held') {
      check(!used.has(operationId));
      used.add(operationId);
    }
    if (kind === 'dispute') {
      check(total === 0);
      if (phase === 'held') {
        check(!disputeId);
        disputeId = operationId;
      } else {
        check(phase === 'released' && disputeId === operationId);
        disputeId = null;
      }
      continue;
    }
    check(['refund', 'payout'].includes(kind) && total > 0);
    if (phase === 'reserved') {
      check(!pending && !disputeId && paidPaise === 0);
      if (kind === 'refund') check(fields.every(key => row[key] <= remaining[key]));
      else check(row.hostPaise === remaining.hostPaise && !row.feePaise && !row.taxPaise);
      pending = row;
      continue;
    }
    check(pending && pending.operationId === operationId && pending.kind === kind &&
      sameLines(row, pending) && ['confirmed', 'failed'].includes(phase));
    if (phase === 'confirmed') {
      check(!disputeId);
      if (kind === 'refund') refundedPaise += total;
      else paidPaise = total;
      for (const key of fields) remaining[key] -= row[key];
    }
    pending = null;
  }
  check(BigInt(lineTotal(remaining)) + BigInt(refundedPaise) + BigInt(paidPaise) === BigInt(invoice.totalPaise));
  return { remaining, refundedPaise, paidPaise, pending, disputeId, sequence };
}

export function compareStatement(capture, hostId, state, statement) {
  const expected = {
    account: capture.account, provider: 'fake', mode: 'test', currency: 'INR',
    paymentId: capture.paymentId, orderId: capture.orderId, hostId: String(hostId),
    capturedPaise: capture.amountPaise, refundedPaise: state.refundedPaise, paidPaise: state.paidPaise
  };
  return Object.keys(expected).filter(key => statement?.[key] !== expected[key]);
}

export function settlementRow(kind, phase, operationId, sequence, lines = empty()) {
  check(isOperation(operationId), 400);
  return { kind, phase, operationId, sequence, ...lines,
    clearingCreditPaise: phase === 'confirmed' ? lineTotal(lines) : 0 };
}
