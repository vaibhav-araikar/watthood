import mongoose from 'mongoose';
import Admin from '../models/admin.model.js';
import AdminSession from '../models/adminSession.model.js';
import AdminAuditLog from '../models/adminAuditLog.model.js';
import { comparePassword, hashPassword } from '../utils/password.js';
import { decryptTotpSecret, matchTotpStep, newAdminToken, hashAdminToken, isAdminToken, SESSION_DURATION_MS, getAdminPermissions } from '../utils/adminSecurity.js';

export async function initializeAdminIndexes() {
  await Admin.createIndexes();
  await AdminSession.createIndexes();
  await AdminAuditLog.createIndexes();
}

export const formatAdmin = admin => ({ id: String(admin._id), name: admin.name, email: admin.email, role: admin.role, permissions: getAdminPermissions(admin.role) });

export async function loginAdmin({ email, password, otp }) {
  const admin = await Admin.findOne({ email }).select('+passwordHash +totpSecretEncrypted +lastTotpStep').lean();
  if (!admin) { await hashPassword(password); return null; }
  if (!(await comparePassword(password, admin.passwordHash)) || admin.status !== 'active') return null;
  const secret = decryptTotpSecret(admin.totpSecretEncrypted, admin._id);
  const step = matchTotpStep(secret, otp, admin.lastTotpStep);
  if (step === null) return null;
  const token = newAdminToken();
  return mongoose.connection.transaction(async session => {
    // Recheck credentials, status and time step inside transaction. A code cannot create two sessions.
    if (matchTotpStep(secret, otp, admin.lastTotpStep) !== step) return null;
    const updated = await Admin.findOneAndUpdate({ _id: admin._id, status: 'active', passwordHash: admin.passwordHash, totpSecretEncrypted: admin.totpSecretEncrypted, lastTotpStep: { $lt: step } }, { $set: { lastTotpStep: step, lastLoginAt: new Date() } }, { session, returnDocument: 'after' }).lean();
    if (!updated) return null;
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
    const [record] = await AdminSession.create([{ adminId: admin._id, tokenHash: hashAdminToken(token), expiresAt }], { session });
    await AdminAuditLog.create([{ adminId: admin._id, action: 'admin.login', sessionId: record._id }], { session });
    return { token, expiresAt, admin: formatAdmin(updated) };
  });
}

export async function getAdminSession(token) {
  if (!isAdminToken(token)) return null;
  const record = await AdminSession.findOne({ tokenHash: hashAdminToken(token), revokedAt: null, expiresAt: { $gt: new Date() } }).lean();
  if (!record) return null;
  const admin = await Admin.findOne({ _id: record.adminId, status: 'active' }).lean();
  if (!admin || !getAdminPermissions(admin.role).includes('admin:access')) return null;
  return { admin: formatAdmin(admin), sessionId: record._id, expiresAt: record.expiresAt };
}

export async function logoutAdmin(adminId, sessionId) {
  return mongoose.connection.transaction(async session => {
    const result = await AdminSession.updateOne({ _id: sessionId, adminId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
    if (result.modifiedCount === 1) await AdminAuditLog.create([{ adminId, action: 'admin.logout', sessionId }], { session });
    return true;
  });
}
