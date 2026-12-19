import mongoose from 'mongoose';
import { normalizeReview, REVIEW_DIRECTIONS } from '../utils/sessionReview.js';

const ref = model => ({ type: mongoose.Schema.Types.ObjectId, ref: model, required: true, immutable: true });
const schema = new mongoose.Schema({
  sessionId: ref('ChargingSession'), bookingId: ref('Booking'), hostId: ref('Host'),
  chargerId: ref('Charger'), driverId: ref('User'), authorId: ref('User'), recipientId: ref('User'),
  direction: { type: String, required: true, enum: REVIEW_DIRECTIONS, immutable: true, cast: false },
  rating: { type: Number, required: true, min: 1, max: 5, immutable: true, cast: false, validate: Number.isInteger },
  comment: { type: String, default: '', cast: false, select: false },
  status: { type: String, default: 'pending', enum: ['pending'], required: true, cast: false }
}, {
  collection: 'reviews', strict: 'throw', versionKey: false, timestamps: { updatedAt: false },
  autoCreate: false, autoIndex: false,
  toJSON: { transform: (_doc, data) => ({ id: String(data._id), status: data.status }) }
});

schema.pre('validate', function () {
  const driverIsAuthor = this.direction === 'driver_to_host';
  if (String(this.authorId) === String(this.recipientId) ||
      String(this.driverId) !== String(driverIsAuthor ? this.authorId : this.recipientId)) {
    this.invalidate('direction', 'Invalid review participants');
  }
  if (this.isNew && this.rating != null) {
    try { this.comment = normalizeReview({ rating: this.rating, comment: this.comment }).comment; }
    catch { this.invalidate('comment', 'Invalid review content'); }
  }
});
schema.index({ sessionId: 1, direction: 1 }, { unique: true, name: 'one_review_per_session_direction' });
schema.index({ bookingId: 1, direction: 1 }, { unique: true, name: 'one_review_per_booking_direction' });
schema.index({ recipientId: 1, direction: 1, createdAt: -1, _id: -1 });
schema.index({ authorId: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, createdAt: 1, _id: 1 });

// Review content stays private. Future moderation decisions belong in a separate audit trail.
function denyChange() { throw new Error('Review submissions are append-only'); }
schema.pre('save', function () { if (!this.isNew) denyChange(); });
schema.pre(['updateOne','updateMany','replaceOne','findOneAndReplace','findOneAndUpdate',
  'findOneAndDelete','deleteOne','deleteMany','bulkWrite','insertMany'], denyChange);
schema.pre('deleteOne', { document: true, query: false }, denyChange);

export default mongoose.model('SessionReview', schema);
