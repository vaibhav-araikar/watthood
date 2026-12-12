import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const ADMIN_ROLES = ['super_admin', 'operations_admin', 'support_admin', 'analyst'];
export const SESSION_DURATION_MS = 30 * 60 * 1000;

export function encodeBase32(bytes) {
  let value = 0, bits = 0, result = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; result += alphabet[(value >>> bits) & 31]; }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}

export function decodeBase32(secret) {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error('Invalid authenticator secret');
  let value = 0, bits = 0; const bytes = [];
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char); bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  return Buffer.from(bytes);
}

export const newTotpSecret = () => encodeBase32(randomBytes(20));

// RFC 6238: 30-second time step, HMAC-SHA1, six digits
export function totpAtStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

export function matchTotpStep(secret, code, lastStep = -1, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current, current - 1, current + 1]) {
    if (step < 0 || step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(code), Buffer.from(totpAtStep(secret, step)))) return step;
  }
  return null;
}

function encryptionKey(key = process.env.ADMIN_TOTP_ENCRYPTION_KEY) {
  if (typeof key !== 'string' || !/^[a-fA-F0-9]{64}$/.test(key)) throw new Error('Admin encryption key is not configured');
  return Buffer.from(key, 'hex');
}
export function validateAdminConfig() { encryptionKey(); }

// Bind the encrypted secret to its administrator ID
export function encryptTotpSecret(secret, adminId, key) {
  decodeBase32(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(key), iv);
  cipher.setAAD(Buffer.from(String(adminId)));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString('hex')).join('.');
}
export function decryptTotpSecret(value, adminId, key) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(value)) throw new Error('Invalid encrypted secret');
  const [iv, tag, ciphertext] = value.split('.').map(v => Buffer.from(v, 'hex'));
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(key), iv);
  decipher.setAAD(Buffer.from(String(adminId))); decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export const newAdminToken = () => `whadm_${randomBytes(32).toString('hex')}`;
export const isAdminToken = token => typeof token === 'string' && /^whadm_[a-f0-9]{64}$/.test(token);
export const hashAdminToken = token => createHash('sha256').update(token).digest('hex');

// Only explicitly granted permissions are permitted, including for super admins
const permissions = {
  super_admin: ['admin:access', 'users:read', 'users:manage', 'hosts:read', 'chargers:read', 'chargers:review', 'audit:read', 'analytics:read'],
  operations_admin: ['admin:access', 'hosts:read', 'chargers:read', 'chargers:review'],
  support_admin: ['admin:access', 'users:read', 'hosts:read'],
  analyst: ['admin:access', 'analytics:read'],
};
export const getAdminPermissions = role => Object.hasOwn(permissions, role) ? [...permissions[role]] : [];
export const hasAdminPermission = (role, permission) => getAdminPermissions(role).includes(permission);
