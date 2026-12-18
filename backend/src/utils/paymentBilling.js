// Internal test fixtures only. Never pass request bodies directly to these helpers.
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const idPattern = /^[a-f0-9]{24}$/i;

function requireValue(condition, message) {
  if (!condition) throw new RangeError(message);
}

function id(value) {
  const hex = typeof value === 'string' ? value : value?.toHexString?.();
  requireValue(typeof hex === 'string' && idPattern.test(hex), 'Invalid billing reference');
  return hex.toLowerCase();
}

function count(value, max = Number.MAX_SAFE_INTEGER) {
  requireValue(Number.isSafeInteger(value) && value >= 0 && value <= max, 'Invalid billing integer');
  return BigInt(value);
}

function paise(value) {
  requireValue(value >= 0n && value <= MAX, 'Amount exceeds supported range');
  return Number(value);
}

function share(base, bps) {
  return (base * count(bps, 10000) + 5000n) / 10000n;
}

// The example tax applies to the fee only. Both rates must be supplied explicitly.
export function calculateTestBill(electricityCostPaise, feeBps, testFeeTaxBps) {
  const electricity = count(electricityCostPaise);
  const fee = share(electricity, feeBps);
  const tax = share(fee, testFeeTaxBps);
  return {
    electricityCostPaise: paise(electricity),
    platformFeePaise: paise(fee),
    feeTaxPaise: paise(tax),
    totalPaise: paise(electricity + fee + tax)
  };
}

export function validateTestTerms(terms) {
  requireValue(terms?.mode === 'test' && terms.currency === 'INR', 'Test INR terms required');
  requireValue(typeof terms.policyVersion === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(terms.policyVersion), 'Invalid policy version');
  requireValue(terms.acceptedAt instanceof Date && Number.isFinite(+terms.acceptedAt), 'Missing acceptance');
  count(terms.feeBps, 10000);
  count(terms.testFeeTaxBps, 10000);
  requireValue(count(terms.pricePerKWhPaise, 10000) > 0n, 'Invalid electricity rate');
  for (const key of ['bookingId', 'driverId', 'hostId', 'chargerId']) id(terms[key]);
}

export function validateTestInvoice(invoice) {
  validateTestTerms(invoice);
  for (const key of ['sessionId', 'termsId']) id(invoice[key]);
  const energy = count(invoice.energyConsumedWh);
  const amount = calculateTestBill(invoice.electricityCostPaise, invoice.feeBps, invoice.testFeeTaxBps);
  // Mirror the charging module's rounding as an integrity check. Bill the stored subtotal once.
  const expected = (energy * BigInt(invoice.pricePerKWhPaise) + 500n) / 1000n;
  requireValue(expected === BigInt(invoice.electricityCostPaise), 'Inconsistent electricity subtotal');
  for (const key of Object.keys(amount)) {
    requireValue(invoice[key] === amount[key], 'Inconsistent invoice amounts');
  }
}

// Inputs are server-loaded records. The caller must resolve the accepted snapshot by booking.
export function buildTestInvoice(booking, session, terms) {
  validateTestTerms(terms);
  requireValue(booking?.status === 'completed' && session?.status === 'completed', 'Completion required');
  requireValue(booking.currency === 'INR' && session.currency === 'INR', 'INR required');
  requireValue(session.platformFeePaise === null, 'Charging fee must be unset');
  requireValue(booking.pricePerKWhPaise === terms.pricePerKWhPaise &&
    session.pricePerKWhPaise === terms.pricePerKWhPaise, 'Electricity rate mismatch');
  requireValue(booking.startsAt instanceof Date && session.checkedInAt instanceof Date &&
    +terms.acceptedAt <= +booking.startsAt && +terms.acceptedAt <= +session.checkedInAt,
    'Terms must precede charging');
  requireValue(id(session.initialReadingId) !== id(session.finalReadingId), 'Distinct readings required');
  requireValue(id(booking._id) === id(session.bookingId) && id(booking._id) === id(terms.bookingId),
    'Booking mismatch');
  for (const key of ['driverId', 'hostId', 'chargerId', 'vehicleId']) {
    requireValue(id(booking[key]) === id(session[key]), 'Session reference mismatch');
    if (key !== 'vehicleId') requireValue(id(booking[key]) === id(terms[key]), 'Terms reference mismatch');
  }
  const draft = {
    mode: 'test', currency: 'INR', termsId: id(terms._id), sessionId: id(session._id),
    bookingId: id(booking._id), driverId: id(booking.driverId), hostId: id(booking.hostId),
    chargerId: id(booking.chargerId), policyVersion: terms.policyVersion,
    acceptedAt: new Date(terms.acceptedAt), feeBps: terms.feeBps, testFeeTaxBps: terms.testFeeTaxBps,
    pricePerKWhPaise: terms.pricePerKWhPaise, energyConsumedWh: session.energyConsumedWh,
    ...calculateTestBill(session.electricityCostPaise, terms.feeBps, terms.testFeeTaxBps)
  };
  validateTestInvoice(draft);
  return draft;
}

// A single balanced posting records the gross split, without implying receipt of funds.
export function buildTestPosting(invoice) {
  validateTestInvoice(invoice);
  if (invoice.totalPaise === 0) return null;
  return {
    invoiceId: id(invoice._id), mode: 'test', currency: 'INR', kind: 'invoice_issued',
    receivableDebitPaise: invoice.totalPaise,
    hostCreditPaise: invoice.electricityCostPaise,
    platformCreditPaise: invoice.platformFeePaise,
    taxCreditPaise: invoice.feeTaxPaise
  };
}

export function buildTestAttempt(invoice, operationId) {
  validateTestInvoice(invoice);
  requireValue(invoice.totalPaise > 0, 'Zero balance requires no checkout');
  requireValue(typeof operationId === 'string' && /^[a-f0-9]{32}$/.test(operationId), 'Invalid operation ID');
  return {
    mode: 'test', currency: 'INR', provider: 'fake', invoiceId: id(invoice._id),
    operationId, amountPaise: invoice.totalPaise
  };
}
