import mongoose from 'mongoose';
// Append-only through the application; no public update or delete routes
const schema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  action: { type: String, enum: ['admin.login', 'admin.logout', 'user.suspend', 'user.reactivate', 'charger.approve', 'charger.reject', 'charger.return_to_draft', 'charger.evidence_view','host.suspend','host.reactivate','charger.suspend','charger.reopen'], required: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  targetId: { type: mongoose.Schema.Types.ObjectId, },
  targetType: { type: String, enum: ['user','charger'] },
  evidenceType: { type: String, enum: ['charger','connector','meter','installation','safety_document'] },
  chargerRevision: { type: Date },
  verificationMethod: { type: String, enum: ['site_inspection','independent_survey'] },
  verificationReference: { type: String, maxlength: 300 },
  verificationChecks: { type: new mongoose.Schema({ location:Boolean, equipment:Boolean, metering:Boolean, electricalSafety:Boolean, propertyAuthorization:Boolean, safeAccess:Boolean }, {_id:false}), default:undefined },
  reason: { type: String, maxlength: 300 },
  previousStatus: { type: String, enum: ['active','suspended','draft','pending_review','approved','rejected'] },
  newStatus: { type: String, enum: ['active','suspended','draft','pending_review','approved','rejected'] },
}, { timestamps: { createdAt: true, updatedAt: false }, collection: 'adminAuditLogs' });
schema.index({ adminId: 1, createdAt: -1 });
export default mongoose.model('AdminAuditLog', schema);
