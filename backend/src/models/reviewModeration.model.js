import mongoose from 'mongoose';
import { nextReviewState } from '../utils/reviewModeration.js';

const id = () => ({ type: mongoose.Schema.Types.ObjectId, required: true, immutable: true });
const text = () => ({ type: String, cast: false, required: true, immutable: true });
function auditSchema(collection, minRevision, fields) {
  const schema = new mongoose.Schema({
    reviewId: id(), actorId: id(), loginId: id(),
    revision: { type: Number, cast: false, min: minRevision, required: true, validate: Number.isSafeInteger },
    ...fields
  }, {
    collection, strict: 'throw', versionKey: false, timestamps: { updatedAt: false },
    autoIndex: false, autoCreate: false, toJSON: { transform: () => ({}) }
  });
  function denyChange() { throw new Error('Review audit entries are append-only'); }
  schema.pre('save', function () { if (!this.isNew) denyChange(); });
  schema.pre(['deleteOne', 'deleteMany', 'updateOne', 'updateMany', 'replaceOne', 'findOneAndReplace',
    'findOneAndUpdate', 'findOneAndDelete', 'bulkWrite', 'insertMany'], denyChange);
  schema.pre('deleteOne', { document: true, query: false }, denyChange);
  return schema;
}

const events = auditSchema('reviewEvents', 1, {
  actorType: { ...text(), enum: ['admin', 'recipient'] },
  action: text(), reason: text(), previous: text(), state: text()
});
events.pre('validate', function () {
  if ((this.action === 'report') !== (this.actorType === 'recipient') ||
      (this.revision === 1) !== (this.previous === 'pending') ||
      nextReviewState(this.previous, this.action, this.reason) !== this.state) {
    throw new Error('Invalid review event');
  }
});
events.index({ reviewId: 1, revision: -1 }, { unique: true, name: 'review_revision' });
events.index({ reviewId: 1, actorId: 1 }, {
  unique: true, partialFilterExpression: { action: 'report' }, name: 'one_recipient_report'
});
events.index({ actorType: 1, actorId: 1, createdAt: -1 });

const inspections = auditSchema('reviewInspections', 0, {});
inspections.index({ reviewId: 1, actorId: 1, loginId: 1, revision: 1, createdAt: -1 });

export const ReviewEvent = mongoose.model('ReviewEvent', events);
export const ReviewInspection = mongoose.model('ReviewInspection', inspections);
