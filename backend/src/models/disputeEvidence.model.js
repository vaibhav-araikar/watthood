import mongoose from 'mongoose';
import { normalizeFinding } from '../utils/disputeLifecycle.js';
import { storedLimit, verifyResponseContent } from '../utils/disputeEvidence.js';

const id = () => ({ type: mongoose.Schema.Types.ObjectId, required: true, immutable: true });
const hash = () => ({ type: String, required: true, immutable: true, cast: false, match: /^[a-f0-9]{64}$/ });
const hidden = { transform: () => ({}) };
function record(collection, fields) {
  const schema = new mongoose.Schema({
    caseId: id(), actorId: id(), loginId: id(),
    revision: { type: Number, min: 1, cast: false, validate: Number.isSafeInteger, immutable: true, required: true },
    ...fields
  }, {
    collection, strict: 'throw', versionKey: false, timestamps: { updatedAt: false },
    autoIndex: false, autoCreate: false, toJSON: hidden, toObject: hidden
  });
  function deny() { throw new Error('Dispute evidence is append-only'); }
  schema.pre('save', function () { if (!this.isNew) deny(); });
  schema.pre(['updateOne','updateMany','deleteOne','deleteMany','replaceOne','findOneAndUpdate',
    'findOneAndDelete','findOneAndReplace','bulkWrite','insertMany'], deny);
  schema.pre('deleteOne', { document: true, query: false }, deny);
  return schema;
}

const invites = record('disputeInvitations', { participantId: id(), inspectionId: id() });
invites.index({ caseId: 1, revision: 1 }, { unique: true, name: 'one_case_invite_per_revision' });

const responses = record('disputeResponses', {
  requestId: { type: String, required: true, immutable: true, cast: false, match: /^[a-f0-9]{32}$/, select: false },
  side: { type: String, enum: ['reporter','respondent'], required: true, immutable: true, cast: false },
  invitationId: { type: mongoose.Schema.Types.ObjectId, default: null, immutable: true },
  text: { type: String, immutable: true, required: true, cast: false, select: false },
  contentHash: { ...hash(), select: false },
  imageHash: { ...hash(), required: false, default: null, select: false },
  bytes: { type: Buffer, immutable: true, select: false, default: null,
    validate: value => value == null || (value.length > 0 && value.length <= storedLimit) }
});
responses.pre('validate', function () {
  if (!this.isNew) return;
  try {
    if (normalizeFinding(this.text) !== this.text || (this.side === 'respondent') !== Boolean(this.invitationId)) {
      throw new Error();
    }
    verifyResponseContent(this);
  } catch { this.invalidate('text', 'Invalid response or attachment'); }
});
responses.index({ actorId: 1, requestId: 1 }, { unique: true, name: 'response_request_per_actor' });
responses.index({ caseId: 1, actorId: 1, imageHash: 1 }, {
  unique: true, name: 'one_case_image_per_actor', partialFilterExpression: { imageHash: { $type: 'string' } }
});
responses.index({ caseId: 1, _id: 1 });

const access = record('disputeEvidenceAccess', { responseId: id(), contentHash: hash(), inspectionId: id() });
access.index({ caseId: 1, revision: 1, actorId: 1, loginId: 1, createdAt: -1 });
export const DisputeInvitation = mongoose.model('DisputeInvitation', invites);
export const DisputeResponse = mongoose.model('DisputeResponse', responses);
export const DisputeEvidenceAccess = mongoose.model('DisputeEvidenceAccess', access);
export const evidenceModels = [DisputeInvitation, DisputeResponse, DisputeEvidenceAccess];
