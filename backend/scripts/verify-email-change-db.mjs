import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import User from "../src/models/user.model.js";
import AuthSession from "../src/models/authSession.model.js";
import PasswordReset from "../src/models/passwordReset.model.js";
import OtpChallenge from "../src/models/otpChallenge.model.js";
import HostOtpChallenge from "../src/models/hostOtpChallenge.model.js";
import EmailChangeChallenge from "../src/models/emailChangeChallenge.model.js";
import { createEmailChangeService } from "../src/services/emailChange.service.js";
import { hashPassword } from "../src/utils/password.js";

assert.notEqual(process.env.NODE_ENV, "production");
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI, "Dedicated test MongoDB URI required");
const dbName = "wh_test_email_" + randomUUID().replaceAll("-", "").slice(0, 16);
const models = [User, AuthSession, PasswordReset, OtpChallenge, HostOtpChallenge, EmailChangeChallenge];
const mail = new Map();
let failDelivery = false;
let notificationCount = 0;
const service = createEmailChangeService({
  checkEmail: async (email) => { if (email.endsWith("@blocked.test")) throw Object.assign(new Error("Blocked test domain"), { code: "DISPOSABLE_EMAIL" }); },
  canDeliver: () => true,
  deliver: async (email, code, purpose) => { if (failDelivery) throw new Error("Synthetic delivery failure"); mail.set(`${email}:${purpose}`, code); },
  notify: async () => { notificationCount++; },
});
let connected = false;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, { dbName, serverSelectionTimeoutMS: 10000 });
  assert.equal(mongoose.connection.name, dbName);
  connected = true;
  for (const model of models) await model.createIndexes();
  const password = "Synthetic-test-password!";
  const passwordHash = await hashPassword(password);
  const fixture = async (index, email, role = "driver") => {
    const user = await User.create({ name: `Test user ${index}`, email, phone: `+91900000000${index}`, passwordHash, role, emailVerifiedAt: new Date() });
    const session = await AuthSession.create({ userId: user._id, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3600000) });
    return { user, session };
  };
  const a = await fixture(1, "old@example.test", "verified_host");
  const b = await fixture(2, "other@example.test");
  const extra = await AuthSession.create({ userId: a.user._id, refreshTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3600000) });
  const newEmail = "new@example.test";
  const data = { currentPassword: password, newEmail };
  const request = (override = {}) => service.request(a.user._id, a.session._id, { ...data, ...override });
  const clearCooldown = () => EmailChangeChallenge.updateOne({ userId: a.user._id }, { $set: { resendAvailableAt: new Date(0) } });
  const codes = (challenge) => ({ challengeId: challenge.challengeId, currentEmailOtp: mail.get("old@example.test:current"), newEmailOtp: mail.get(`${newEmail}:new`) });
  await assert.rejects(() => request({ currentPassword: "wrong" }), { code: "INCORRECT_PASSWORD" });
  await assert.rejects(() => request({ newEmail: a.user.email }), { code: "EMAIL_UNCHANGED" });
  await assert.rejects(() => request({ newEmail: b.user.email }), { code: "EMAIL_UNAVAILABLE" });
  await assert.rejects(() => request({ newEmail: "fake@blocked.test" }), { code: "DISPOSABLE_EMAIL" });
  assert.equal(mail.size, 0);
  console.log("PASS: Invalid password, same email, duplicate and blocked email rejected before delivery");
  failDelivery = true;
  await assert.rejects(request, { code: "EMAIL_CHANGE_DELIVERY_FAILED" });
  assert.ok((await EmailChangeChallenge.findOne({ userId: a.user._id })).consumedAt);
  failDelivery = false;
  await clearCooldown();
  const first = await request();
  assert.equal(first.oldCode, undefined);
  assert.equal(first.newCode, undefined);
  assert.notEqual(codes(first).currentEmailOtp, codes(first).newEmailOtp);
  await assert.rejects(request, { code: "EMAIL_CHANGE_COOLDOWN" });
  await assert.rejects(() => service.verify(b.user._id, b.session._id, codes(first)), { code: "EMAIL_CHANGE_INVALID" });
  await assert.rejects(() => service.verify(a.user._id, extra._id, codes(first)), { code: "EMAIL_CHANGE_INVALID" });
  console.log("PASS: Delivery failure, cooldown, private codes and account/session binding");
  for (let i = 0; i < 5; i++) {
    const valid = codes(first);
    await assert.rejects(() => service.verify(a.user._id, a.session._id, { ...valid, currentEmailOtp: valid.newEmailOtp }), { code: "EMAIL_CHANGE_INCORRECT" });
  }
  await assert.rejects(() => service.verify(a.user._id, a.session._id, codes(first)), { code: "EMAIL_CHANGE_ATTEMPTS" });
  assert.equal((await EmailChangeChallenge.findOne({ userId: a.user._id })).attempts, 5);
  await clearCooldown();
  const second = await request();
  await EmailChangeChallenge.updateOne({ userId: a.user._id }, { $set: { expiresAt: new Date(0) } });
  await assert.rejects(() => service.verify(a.user._id, a.session._id, codes(second)), { code: "EMAIL_CHANGE_INVALID" });
  await clearCooldown();
  const third = await request();
  await assert.rejects(() => service.verify(a.user._id, a.session._id, { ...codes(third), challengeId: first.challengeId }), { code: "EMAIL_CHANGE_INVALID" });
  console.log("PASS: Five attempts, expiry and old challenge rejection");
  // Create a competing user after OTP request to test transaction rollback
  const competing = await fixture(3, newEmail);
  await assert.rejects(() => service.verify(a.user._id, a.session._id, codes(third)), { code: "EMAIL_UNAVAILABLE" });
  assert.equal((await User.findById(a.user._id)).email, a.user.email);
  assert.equal((await AuthSession.findById(a.session._id)).revokedAt, null);
  await User.deleteOne({ _id: competing.user._id });
  await PasswordReset.create({ userId: a.user._id, email: a.user.email, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60000) });
  await OtpChallenge.create({ userId: a.user._id, channel: "email", destination: a.user.email, challengeId: randomUUID(), otpHash: "synthetic", resendAvailableAt: new Date(), expiresAt: new Date(Date.now() + 60000) });
  await HostOtpChallenge.create({ userId: a.user._id, hostId: new mongoose.Types.ObjectId(), applicationUpdatedAt: new Date(), destination: a.user.email, challengeId: randomUUID(), otpHash: "synthetic", resendAvailableAt: new Date(), expiresAt: new Date(Date.now() + 60000) });
  const results = await Promise.allSettled([service.verify(a.user._id, a.session._id, codes(third)), service.verify(a.user._id, a.session._id, codes(third))]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const updated = await User.findById(a.user._id);
  assert.equal(updated.email, newEmail);
  assert.equal(updated.role, "verified_host");
  assert.equal(updated._id.toString(), a.user._id.toString());
  assert.equal(await AuthSession.countDocuments({ userId: a.user._id, revokedAt: null }), 0);
  assert.equal((await AuthSession.findById(extra._id)).revokeReason, "email_change");
  for (const model of [PasswordReset, OtpChallenge, HostOtpChallenge]) assert.equal(await model.countDocuments({ userId: a.user._id }), 0);
  assert.equal((await AuthSession.findById(b.session._id)).revokedAt, null);
  assert.equal(notificationCount, 1);
  await assert.rejects(() => service.verify(a.user._id, a.session._id, codes(third)), { code: "EMAIL_CHANGE_SESSION_INVALID" });
  console.log("PASS: Duplicate rollback, concurrent verification, role preservation, revocation, cleanup and replay prevention");
  console.log("ALL EMAIL CHANGE DATABASE CHECKS PASSED");
} finally {
  try {
    if (connected && mongoose.connection.readyState === 1 && mongoose.connection.name === dbName && /^wh_test_email_[a-f0-9]{16}$/.test(dbName)) {
      await mongoose.connection.dropDatabase();
      console.log("PASS: Temporary email-change database removed");
    }
  } finally { await mongoose.disconnect(); }
}
