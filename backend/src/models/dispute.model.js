import mongoose from 'mongoose';
import { reportCategories, disputeCategories, parseIntake, caseReceipt } from '../utils/disputeIntake.js';

const id = () => ({ type: mongoose.Schema.Types.ObjectId, required: true, immutable: true });
const text = () => ({ type: String, cast: false, required: true, immutable: true });
function appendOnly(fields, collection) {
  const schema = new mongoose.Schema(fields, {
    collection, strict: 'throw', timestamps: { updatedAt: false }, versionKey: false,
    autoIndex: false, autoCreate: false,
    toJSON: { transform: () => ({}) }, toObject: { transform: () => ({}) }
  });
  function deny() { throw new Error('Case records are append-only'); }
  schema.pre('save', function () { if (!this.isNew) deny(); });
  schema.pre(['updateOne','updateMany','replaceOne','findOneAndUpdate','findOneAndReplace',
    'findOneAndDelete','deleteOne','deleteMany','bulkWrite','insertMany'], deny);
  schema.pre('deleteOne', { document: true, query: false }, deny);
  return schema;
}
const cases = appendOnly({
  bookingId: id(), hostId: id(), driverId: id(), chargerId: id(),
  sessionId: { type: mongoose.Schema.Types.ObjectId, default: null, immutable: true },
  reporterId: id(), reporterRole: { ...text(), enum: ['driver', 'host'] },
  requestId: { ...text(), select: false }, description: { ...text(), select: false },
  kind: { ...text(), enum: ['report', 'dispute'] },
  category: { ...text(), enum: [...reportCategories, ...disputeCategories] }
}, 'disputes');
cases.pre('validate', function () {
  if (!this.isNew) return;
  const { category, description, requestId } = this;
  try {
    const parsed = parseIntake({ category, description, requestId });
    if (parsed.description !== description || parsed.kind !== this.kind ||
        ['meter', 'billing'].includes(category) !== Boolean(this.sessionId) ||
        (this.reporterRole === 'driver') !== (String(this.driverId) === String(this.reporterId))) {
      throw new Error();
    }
  } catch { this.invalidate('category', 'Inconsistent case input'); }
});
cases.set('toJSON', { transform: (_doc, data) => data.createdAt ? caseReceipt(data) : {} });
cases.index({ reporterId: 1, requestId: 1 }, { unique: true, name: 'case_request_per_account' });
cases.index({ bookingId: 1, reporterId: 1, category: 1 }, {
  unique: true, partialFilterExpression: { kind: 'dispute' }, name: 'case_dispute_per_topic'
});
cases.index({ reporterId: 1, _id: -1 });
const events = appendOnly({
  caseId: id(), actorId: id(), loginId: id(),
  action: { ...text(), enum: ['opened'] },
  revision: { type: Number, required: true, immutable: true, cast: false, enum: [1] }
}, 'disputeEvents');
events.index({ caseId: 1, revision: 1 }, { unique: true, name: 'case_event_revision' });

export const Dispute = mongoose.model('Dispute', cases);
export const DisputeEvent = mongoose.model('DisputeEvent', events);
