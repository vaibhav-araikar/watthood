import mongoose from 'mongoose';

const ref = model => ({ type: mongoose.Schema.Types.ObjectId, ref: model, required: true, immutable: true });
const text = match => ({ type: String, cast: false, match, required: true, immutable: true });
const key = () => text(/^[a-f0-9]{32}$/);
const amount = () => ({
  type: Number, cast: false, min: 1, required: true, immutable: true, validate: Number.isSafeInteger
});
const state = values => ({ type: String, required: true, enum: values });
function record(collection, fields) {
  return new mongoose.Schema({
    mode: text(/^test$/), provider: text(/^fake$/), account: text(/^test_[a-z0-9]{8,32}$/),
    currency: text(/^INR$/), orderId: key(), amountPaise: amount(), ...fields
  }, { collection, strict: 'throw', timestamps: true, autoCreate: false, autoIndex: false });
}

const checkout = record('paymentCheckouts', {
  invoiceId: ref('Invoice'), attemptId: ref('PaymentAttempt'),
  status: state(['ready', 'captured', 'review'])
});
checkout.index({ invoiceId: 1 }, { unique: true });
checkout.index({ attemptId: 1 }, { unique: true });
checkout.index({ account: 1, orderId: 1 }, { unique: true });

const event = record('paymentEvents', {
  eventId: key(), paymentId: key(), digest: text(/^[a-f0-9]{64}$/),
  type: { ...state(['authorized', 'captured']), immutable: true },
  status: state(['pending', 'observed', 'applied', 'duplicate', 'review'])
});
event.index({ account: 1, eventId: 1 }, { unique: true });
event.index({ account: 1, status: 1, createdAt: 1 });

const capture = record('paymentCaptures', {
  invoiceId: ref('Invoice'), attemptId: ref('PaymentAttempt'), eventId: key(), paymentId: key(),
  clearingDebitPaise: amount(), receivableCreditPaise: amount()
});
capture.pre('validate', function () {
  if (this.amountPaise !== this.clearingDebitPaise || this.amountPaise !== this.receivableCreditPaise) {
    this.invalidate('amountPaise', 'Capture must balance');
  }
});
capture.pre('save', function () {
  if (!this.isNew) throw new Error('Append-only payment capture');
});
capture.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'insertMany', 'bulkWrite'], function () {
  throw new Error('Append-only payment capture');
});
capture.pre('deleteOne', { document: true, query: false }, function () {
  throw new Error('Append-only payment capture');
});
capture.index({ invoiceId: 1 }, { unique: true });
capture.index({ account: 1, paymentId: 1 }, { unique: true });
capture.index({ account: 1, orderId: 1 }, { unique: true });

export const PaymentCheckout = mongoose.model('PaymentCheckout', checkout);
export const PaymentEvent = mongoose.model('PaymentEvent', event);
export const PaymentCapture = mongoose.model('PaymentCapture', capture);
