import mongoose from 'mongoose';
import { areas } from '../utils/adminAuditTimeline.js';

const id = { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true };
const schema = new mongoose.Schema({
  adminId: { ...id }, sessionId: { ...id },
  action: { type: String, required: true, enum: ['audit.timeline.read'], immutable: true },
  area: { type: String, required: true, enum: areas, immutable: true },
  hours: { type: Number, required: true, enum: [1,24,168], immutable: true },
  continued: { type: Boolean, required: true, immutable: true },
  returned: { type: Number, min: 0, max: 50, required: true, immutable: true, validate: Number.isSafeInteger }
}, { collection: 'testAuditAccess', strict: 'throw', autoIndex: false, autoCreate: false,
  timestamps: { updatedAt: false }, versionKey: false, toJSON: { transform: () => ({}) } });
schema.index({ adminId: 1, createdAt: -1 }, { name: 'audit_reader_time' });

function denyChange() { throw new Error('Audit access entries are append-only'); }
schema.pre('save', function () { if (!this.isNew) denyChange(); });
schema.pre(['deleteOne','deleteMany','updateOne','updateMany','replaceOne','findOneAndReplace',
  'findOneAndUpdate','findOneAndDelete','bulkWrite','insertMany'], denyChange);
schema.pre('deleteOne', { document: true, query: false }, denyChange);

export default mongoose.model('AdminAuditAccess', schema);
