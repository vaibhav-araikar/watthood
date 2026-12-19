import mongoose from 'mongoose';
import { outcomes, normalizeFinding } from '../utils/disputeLifecycle.js';

const id = () => ({ type: mongoose.Schema.Types.ObjectId, required: true, immutable: true });
const revision = () => ({ type: Number, required: true, min: 2, cast: false, immutable: true, validate: Number.isSafeInteger });
const hidden = { transform: () => ({}) };
function audit(collection, fields) {
  const schema = new mongoose.Schema({
    caseId: id(), actorId: id(), loginId: id(), revision: revision(), ...fields
  }, {
    collection, strict: 'throw', autoIndex: false, autoCreate: false, versionKey: false,
    timestamps: { updatedAt: false }, toJSON: hidden, toObject: hidden
  });
  function deny() { throw new Error('Lifecycle audit is append-only'); }
  schema.pre('save', function () { if (!this.isNew) deny(); });
  schema.pre(['deleteOne','deleteMany','updateOne','updateMany','replaceOne','findOneAndReplace',
    'findOneAndUpdate','findOneAndDelete','bulkWrite','insertMany'], deny);
  schema.pre('deleteOne', { document: true, query: false }, deny);
  return schema;
}
const enumText = values => ({ type: String, required: true, enum: values, immutable: true, cast: false });
const steps = audit('disputeSteps', {
  assigneeId: id(),
  action: enumText(['claim','assign','investigate','resolve']),
  previous: enumText(['opened','assigned','investigating']),
  status: enumText(['assigned','investigating','resolved']),
  requestId: { type: String, required: true, immutable: true, cast: false, match: /^[a-f0-9]{32}$/, select: false },
  outcome: { type: String, enum: outcomes, default: null, immutable: true, cast: false },
  finding: { type: String, default: null, immutable: true, cast: false, select: false },
  inspectionId: { type: mongoose.Schema.Types.ObjectId, default: null, immutable: true }
});
steps.pre('validate', function () {
  if (!this.isNew) return;
  const resolving = this.action === 'resolve';
  const valid = {
    claim: this.previous === 'opened' && this.status === 'assigned',
    assign: this.status === 'assigned',
    investigate: this.previous === 'assigned' && this.status === 'investigating',
    resolve: this.previous === 'investigating' && this.status === 'resolved'
  };
  if (!Object.hasOwn(valid, this.action) || !valid[this.action] ||
      (this.previous === 'opened') !== (this.revision === 2) ||
      (this.action !== 'assign' && String(this.actorId) !== String(this.assigneeId))) {
    this.invalidate('action', 'Invalid lifecycle transition');
  }
  if (resolving) {
    try {
      if (!this.inspectionId || !outcomes.includes(this.outcome) || normalizeFinding(this.finding) !== this.finding) {
        throw new Error();
      }
    } catch { this.invalidate('outcome', 'Resolution requires a finding and inspection'); }
  } else if (this.inspectionId != null || this.outcome != null || this.finding != null) {
    this.invalidate('outcome', 'Unexpected resolution fields');
  }
});
steps.index({ caseId: 1, revision: -1 }, { unique: true, name: 'dispute_step_revision' });
steps.index({ actorId: 1, requestId: 1 }, { unique: true, name: 'dispute_step_request' });
const views = audit('disputeInspections', {});
views.index({ caseId: 1, actorId: 1, loginId: 1, revision: 1, createdAt: -1 });
export const DisputeStep = mongoose.model('DisputeStep', steps);
export const DisputeInspection = mongoose.model('DisputeInspection', views);
