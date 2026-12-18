import mongoose from 'mongoose';
import { lineTotal } from '../utils/paymentSettlement.js';

const ref = model => ({ type: mongoose.Schema.Types.ObjectId, ref: model, required: true });
const text = match => ({ type: String, required: true, cast: false, match });
const integer = (min = 0) => ({ type: Number, cast: false, min, validate: Number.isSafeInteger, required: true });
const key = () => text(/^[a-f0-9]{32}$/);
const schema = new mongoose.Schema({
  invoiceId: ref('Invoice'), hostId: ref('Host'), captureId: ref('PaymentCapture'),
  account: text(/^test_[a-z0-9]{8,32}$/), mode: text(/^test$/), provider: text(/^fake$/), currency: text(/^INR$/),
  operationId: key(), paymentId: key(), sequence: integer(1),
  kind: text(/^(refund|payout|dispute)$/), phase: text(/^(reserved|confirmed|failed|held|released)$/),
  hostPaise: integer(), feePaise: integer(), taxPaise: integer(), clearingCreditPaise: integer()
}, {
  collection: 'paymentSettlementJournal', timestamps: { updatedAt: false }, strict: 'throw',
  versionKey: false, autoCreate: false, autoIndex: false
});
schema.index({ account: 1, invoiceId: 1, sequence: 1 }, { unique: true });
schema.index({ account: 1, operationId: 1, phase: 1 }, { unique: true });
schema.index({ account: 1, operationId: 1 }, {
  unique: true, partialFilterExpression: { phase: { $in: ['reserved', 'held'] } }
});
schema.index({ account: 1, hostId: 1, createdAt: -1 });
schema.pre('validate', function () {
  const total = lineTotal(this);
  const hold = this.kind === 'dispute';
  if (hold !== ['held', 'released'].includes(this.phase) || hold !== (total === 0) ||
      (this.kind === 'payout' && (this.feePaise || this.taxPaise)) ||
      this.clearingCreditPaise !== (this.phase === 'confirmed' ? total : 0)) {
    this.invalidate('phase', 'Invalid settlement entry');
  }
});
function reject() { throw new Error('Append-only settlement journal'); }
schema.pre('save', function () { if (!this.isNew) reject(); });
schema.pre(['deleteOne', 'deleteMany', 'updateOne', 'updateMany', 'findOneAndDelete', 'findOneAndUpdate',
  'replaceOne', 'findOneAndReplace', 'insertMany', 'bulkWrite'], reject);
schema.pre('deleteOne', { document: true, query: false }, reject);
export default mongoose.model('PaymentSettlement', schema);
