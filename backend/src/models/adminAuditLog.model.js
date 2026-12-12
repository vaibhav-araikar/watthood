import mongoose from 'mongoose';
// Append-only through the application; no public update or delete routes
const schema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  action: { type: String, enum: ['admin.login', 'admin.logout', 'user.suspend', 'user.reactivate'], required: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  targetId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reason: { type: String, maxlength: 300 },
  previousStatus: { type: String, enum: ['active','suspended'] },
  newStatus: { type: String, enum: ['active','suspended'] },
}, { timestamps: { createdAt: true, updatedAt: false }, collection: 'adminAuditLogs' });
schema.index({ adminId: 1, createdAt: -1 });
export default mongoose.model('AdminAuditLog', schema);
