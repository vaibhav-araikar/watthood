import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID, randomBytes } from 'node:crypto';
import Admin from '../src/models/admin.model.js';
import AdminSession from '../src/models/adminSession.model.js';
import AdminAuditLog from '../src/models/adminAuditLog.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newTotpSecret, encryptTotpSecret, totpAtStep, hashAdminToken } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
assert.notEqual(process.env.NODE_ENV, 'production');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI, 'Dedicated test URI required');
const dbName = 'wh_test_admin_' + randomUUID().replaceAll('-','').slice(0,16);
process.env.ADMIN_TOTP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
let connected = false;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, { dbName, serverSelectionTimeoutMS: 10000 });
  assert.equal(mongoose.connection.name, dbName); connected = true;
  await initializeAdminIndexes();
  const id = new mongoose.Types.ObjectId(), secret = newTotpSecret();
  const email = 'admin@example.test', password = 'Synthetic-test-password-123!';
  await Admin.create({ _id:id, name:'Synthetic admin', email, passwordHash:await hashPassword(password), totpSecretEncrypted:encryptTotpSecret(secret,id), role:'super_admin', bootstrap:true });
  const step = Math.floor(Date.now()/30000), otp = totpAtStep(secret,step);
  assert.equal(await loginAdmin({email,password:'incorrect',otp}),null);
  assert.equal(await loginAdmin({email,password,otp:'bad'}),null);
  assert.equal(await getAdminSession('ordinary.user.jwt'),null);
  console.log('PASS: Incorrect credentials and ordinary tokens rejected');
  const results = await Promise.all([loginAdmin({email,password,otp}),loginAdmin({email,password,otp})]);
  assert.equal(results.filter(Boolean).length,1);
  const result = results.find(Boolean);
  assert.equal((await getAdminSession(result.token)).admin.role,'super_admin');
  assert.equal(await loginAdmin({email,password,otp}),null);
  assert.equal(await AdminSession.countDocuments({ tokenHash:hashAdminToken(result.token) }),1);
  assert.equal(await AdminAuditLog.countDocuments({action:'admin.login'}),1);
  console.log('PASS: Concurrent OTP replay blocked; token hash and audit persisted');
  const session = await getAdminSession(result.token);
  await logoutAdmin(session.admin.id,session.sessionId);
  assert.equal(await getAdminSession(result.token),null);
  assert.equal(await AdminAuditLog.countDocuments({action:'admin.logout'}),1);
  console.log('PASS: Logout revoked token and recorded audit');
  const nextOtp = totpAtStep(secret,Math.floor(Date.now()/30000)+1);
  const second = await loginAdmin({email,password,otp:nextOtp});
  assert.ok(second);
  await Admin.updateOne({_id:id},{$set:{status:'suspended'}});
  assert.equal(await getAdminSession(second.token),null);
  await Admin.updateOne({_id:id},{$set:{status:'active'}});
  await AdminSession.updateOne({tokenHash:hashAdminToken(second.token)},{$set:{expiresAt:new Date(Date.now()-1000)}});
  assert.equal(await getAdminSession(second.token),null);
  console.log('PASS: Suspension and session expiration enforced');
  console.log('ALL ADMIN AUTH DATABASE CHECKS PASSED');
} finally {
  try { if (connected && mongoose.connection.name===dbName) { await mongoose.connection.dropDatabase(); console.log('PASS: Temporary admin database removed'); } }
  finally { await mongoose.disconnect(); }
}
