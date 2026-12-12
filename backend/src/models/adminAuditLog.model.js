import mongoose from 'mongoose';
// Append-only through the application; no public update or delete routes
const schema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  action: { type: String, enum: ['admin.login', 'admin.logout'], required: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, required: true },
}, { timestamps: { createdAt: true, updatedAt: false }, collection: 'adminAuditLogs' });
schema.index({ adminId: 1, createdAt: -1 });
export default mongoose.model('AdminAuditLog', schema);
