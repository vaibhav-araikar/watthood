import mongoose from 'mongoose';
import { validateTestTerms, validateTestInvoice } from '../utils/paymentBilling.js';

const ref = model => ({ type: mongoose.Schema.Types.ObjectId, ref: model, required: true });
const integer = (min = 0, max = Number.MAX_SAFE_INTEGER) => ({
  type: Number, required: true, min, max, cast: false, validate: Number.isSafeInteger
});
const text = options => ({ type: String, required: true, cast: false, ...options });
const constant = value => text({ enum: [value] });

// No update, deletion, or bulk-write path is needed for these test records.
function record(collection, fields, validate) {
  const schema = new mongoose.Schema({
    mode: constant('test'), currency: constant('INR'), ...fields
  }, {
    collection, strict: 'throw', versionKey: false, timestamps: { updatedAt: false },
    autoCreate: false, autoIndex: false
  });
  function rejectChange() { throw new Error('Append-only billing record'); }
  schema.pre('save', function () {
    if (!this.isNew) rejectChange();
  });
  schema.pre(['updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany',
    'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'bulkWrite', 'insertMany'], rejectChange);
  schema.pre('deleteOne', { document: true, query: false }, rejectChange);
  if (validate) {
    schema.pre('validate', function () {
      try { validate(this); }
      catch (error) { this.invalidate('mode', error.message); }
    });
  }
  return schema;
}

function agreedFields() {
  return {
    bookingId: ref('Booking'), driverId: ref('User'), hostId: ref('Host'), chargerId: ref('Charger'),
    pricePerKWhPaise: integer(1, 10000), policyVersion: text({ maxlength: 64 }),
    feeBps: integer(0, 10000), testFeeTaxBps: integer(0, 10000),
    acceptedAt: { type: Date, required: true, cast: false }
  };
}

const terms = record('billingTerms', agreedFields(), validateTestTerms);
terms.index({ bookingId: 1 }, { unique: true });

const invoices = record('invoices', {
  ...agreedFields(), termsId: ref('BillingTerms'), sessionId: ref('ChargingSession'),
  energyConsumedWh: integer(), electricityCostPaise: integer(),
  platformFeePaise: integer(), feeTaxPaise: integer(), totalPaise: integer()
}, validateTestInvoice);
for (const key of ['sessionId', 'bookingId', 'termsId']) invoices.index({ [key]: 1 }, { unique: true });
invoices.index({ driverId: 1, createdAt: -1 });
invoices.index({ hostId: 1, createdAt: -1 });

// An intent is local and has no money movement or capture status.
const attempts = record('paymentAttempts', {
  invoiceId: ref('Invoice'), provider: constant('fake'),
  operationId: text({ match: /^[a-f0-9]{32}$/ }), amountPaise: integer(1)
});
attempts.index({ mode: 1, provider: 1, operationId: 1 }, { unique: true });
attempts.index({ invoiceId: 1, createdAt: -1 });

const postings = record('invoicePostings', {
  invoiceId: ref('Invoice'), kind: constant('invoice_issued'),
  receivableDebitPaise: integer(1), hostCreditPaise: integer(1),
  platformCreditPaise: integer(), taxCreditPaise: integer()
}, entry => {
  const credits = BigInt(entry.hostCreditPaise) + BigInt(entry.platformCreditPaise) +
    BigInt(entry.taxCreditPaise);
  if (credits !== BigInt(entry.receivableDebitPaise)) throw new Error('Unbalanced invoice posting');
});
postings.index({ invoiceId: 1, kind: 1 }, { unique: true });

export const BillingTerms = mongoose.model('BillingTerms', terms);
export const Invoice = mongoose.model('Invoice', invoices);
export const PaymentAttempt = mongoose.model('PaymentAttempt', attempts);
export const InvoicePosting = mongoose.model('InvoicePosting', postings);
