import mongoose from 'mongoose';
import { ADMIN_ROLES } from '../utils/adminSecurity.js';

const schema = new mongoose.Schema({
  name: { type: String, trim: true, required: true, maxlength: 80 },
  email: { type: String, trim: true, lowercase: true, required: true, unique: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  totpSecretEncrypted: { type: String, required: true, select: false },
  lastTotpStep: { type: Number, default: -1, select: false },
  role: { type: String, enum: ADMIN_ROLES, required: true },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  bootstrap: { type: Boolean, default: undefined, immutable: true },
  lastLoginAt: { type: Date, default: null },
}, { timestamps: true, collection: 'admins', toJSON: { transform: (_doc, result) => {
  delete result.passwordHash; delete result.totpSecretEncrypted; delete result.lastTotpStep; delete result.bootstrap; delete result.__v;
  return result;
} } });
// Prevent concurrent creation of two initial super administrators
schema.index({ bootstrap: 1 }, { unique: true, partialFilterExpression: { bootstrap: true } });
export default mongoose.model('Admin', schema);
