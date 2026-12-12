import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { z } from 'zod';
import Admin from '../src/models/admin.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newTotpSecret, encryptTotpSecret, validateAdminConfig } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes } from '../src/services/adminAuth.service.js';
import connectDB from '../src/config/db.js';

assert.equal(process.env.NODE_ENV, 'development', 'Local development only');
assert.equal(process.env.MONGODB_DB_NAME, 'watthood_dev', 'Use the development database only');
validateAdminConfig();
const email = z.string().trim().toLowerCase().email().max(254).parse(process.env.WATTHOOD_BOOTSTRAP_ADMIN_EMAIL);
const password = process.env.WATTHOOD_BOOTSTRAP_ADMIN_PASSWORD;
delete process.env.WATTHOOD_BOOTSTRAP_ADMIN_PASSWORD;
assert.ok(typeof password === 'string' && password.length >= 16 && Buffer.byteLength(password, 'utf8') <= 72, 'Use a unique password of 16 or more characters, at most 72 UTF-8 bytes');
try {
  await connectDB();
  assert.equal(mongoose.connection.name, 'watthood_dev', 'Unexpected database');
  await initializeAdminIndexes();
  if (await Admin.exists({})) throw new Error('An administrator already exists. Bootstrap refused.');
  const id = new mongoose.Types.ObjectId();
  const secret = newTotpSecret();
  await Admin.create({ _id: id, name: 'WattHood Administrator', email, passwordHash: await hashPassword(password), totpSecretEncrypted: encryptTotpSecret(secret, id), role: 'super_admin', bootstrap: true });
  console.log('PASS: Initial administrator created in watthood_dev');
  console.log('Authenticator setup: add a time-based account manually (SHA-1, 6 digits, 30 seconds).');
  console.log('Account:', email);
  console.log('Setup secret (shown once; do not share):', secret);
} finally { await mongoose.disconnect(); }
