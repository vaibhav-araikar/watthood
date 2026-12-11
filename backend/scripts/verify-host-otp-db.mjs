import assert from "node:assert/strict";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import User from "../src/models/user.model.js";
import Host from "../src/models/host.model.js";
import HostOtpChallenge from "../src/models/hostOtpChallenge.model.js";
import { createHostOtpService } from "../src/services/hostOtp.service.js";
import { getHostOtpDeliveryMode } from "../src/services/hostOtpDelivery.service.js";

// Explicit opt-in isolated database test; never run through npm test
const uri = process.env.WATTHOOD_TEST_MONGO_URI;
assert.ok(uri, "WATTHOOD_TEST_MONGO_URI is required");
assert.notEqual(process.env.NODE_ENV, "production");
const databaseName = `wh_hostotp_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
let connected = false;
let number = 0;
const codes = new Map();
const service = createHostOtpService({
  checkEmail: async () => true,
  canDeliver: () => true,
  // Capture codes only inside this synthetic, isolated test. No emails are sent.
  deliver: async (_user, challenge) => { codes.set(challenge.challengeId, challenge.otp); },
});
const pass = (message) => console.log(`PASS: ${message}`);
const validData = (challenge) => ({ challengeId: challenge.challengeId, otp: codes.get(challenge.challengeId) });
const allowResend = (userId) => HostOtpChallenge.updateOne({ userId }, { $set: { resendAvailableAt: new Date(0) } });
const makeUser = async (role = "pending_host") => {
  number += 1;
  return User.create({
    name: "Synthetic Host OTP Fixture", email: `fixture-${number}@example.net`,
    phone: `+9190000000${String(number).padStart(2, "0")}`,
    passwordHash: "unused-fixture-not-a-login-password", role,
    accountStatus: "active", emailVerifiedAt: new Date(),
  });
};
const makeHost = (user) => Host.create({
  userId: user._id, displayName: "Synthetic Host OTP Fixture",
  propertyType: "independent_house", propertyAuthorization: "owner",
  address: { addressLine1: "Test address", city: "Nagpur", state: "Maharashtra", postalCode: "440001", country: "India" },
  declarations: { hasPropertyPermission: true, acceptsSafetyRequirements: true, confirmsInformationAccuracy: true },
  status: "pending_review", submittedAt: new Date(),
});

try {
  await mongoose.connect(uri, { dbName: databaseName, serverSelectionTimeoutMS: 10000 });
  assert.equal(mongoose.connection.name, databaseName);
  connected = true;
  await User.createIndexes();
  await Host.createIndexes();
  await HostOtpChallenge.createIndexes();
  pass("Isolated MongoDB connected; unique challenge index initialized");

  const a = await makeUser();
  const b = await makeUser();
  await makeHost(a);
  await makeHost(b);
  assert.equal(getHostOtpDeliveryMode(a), null);
  pass("Real email delivery disabled for isolated database");

  const driver = await makeUser("driver");
  await assert.rejects(() => service.request(driver._id), { code: "HOST_OTP_NOT_ELIGIBLE" });
  const noApplication = await makeUser();
  await assert.rejects(() => service.request(noApplication._id), { code: "HOST_OTP_NOT_ELIGIBLE" });
  pass("Reject drivers and accounts without submitted applications");

  const blocked = createHostOtpService({
    checkEmail: async () => { throw Object.assign(new Error("Blocked fixture"), { code: "DISPOSABLE_EMAIL" }); },
    canDeliver: () => true,
    deliver: async () => assert.fail("Must not deliver"),
  });
  await assert.rejects(() => blocked.request(a._id), { code: "DISPOSABLE_EMAIL" });
  assert.equal(await HostOtpChallenge.countDocuments({ userId: a._id }), 0);
  pass("Email-policy rejection creates no challenge");

  const concurrent = await Promise.allSettled([service.request(a._id), service.request(a._id)]);
  assert.equal(concurrent.filter((item) => item.status === "fulfilled").length, 1);
  let challenge = concurrent.find((item) => item.status === "fulfilled").value;
  assert.deepEqual(Object.keys(challenge).sort(), ["challengeId", "expiresAt", "resendAvailableAt"].sort());
  assert.equal(await HostOtpChallenge.countDocuments({ userId: a._id }), 1);
  pass("Concurrent requests create one challenge; response contains no OTP or hash");
  await assert.rejects(() => service.request(a._id), { code: "HOST_OTP_COOLDOWN" });
  await assert.rejects(() => service.verify(b._id, validData(challenge)), { code: "HOST_OTP_INVALID_CHALLENGE" });
  pass("Resend cooldown and cross-account isolation");

  const wrong = codes.get(challenge.challengeId) === "000000" ? "111111" : "000000";
  for (let i = 1; i <= 5; i++) {
    await assert.rejects(() => service.verify(a._id, { challengeId: challenge.challengeId, otp: wrong }),
      (error) => error.code === "HOST_OTP_INCORRECT" && error.remainingAttempts === 5 - i);
  }
  assert.equal((await HostOtpChallenge.findOne({ userId: a._id })).attempts, 5);
  await assert.rejects(() => service.verify(a._id, validData(challenge)), { code: "HOST_OTP_ATTEMPTS_EXCEEDED" });
  pass("Five invalid attempts persist; even correct code is then refused");

  await allowResend(a._id);
  const previous = challenge;
  challenge = await service.request(a._id);
  await assert.rejects(() => service.verify(a._id, validData(previous)), { code: "HOST_OTP_INVALID_CHALLENGE" });
  await HostOtpChallenge.updateOne({ userId: a._id }, { $set: { expiresAt: new Date(0) } });
  await assert.rejects(() => service.verify(a._id, validData(challenge)), { code: "HOST_OTP_INVALID_CHALLENGE" });
  pass("Resend replaces previous code; expired challenge rejected");

  await allowResend(a._id);
  challenge = await service.request(a._id);
  await Host.updateOne({ userId: a._id }, { $set: { updatedAt: new Date(Date.now() + 1000) } }, { timestamps: false });
  await assert.rejects(() => service.verify(a._id, validData(challenge)), { code: "HOST_OTP_INVALID_CHALLENGE" });
  pass("OTP is bound to the submitted application revision");

  await allowResend(a._id);
  challenge = await service.request(a._id);
  const originalUpdate = Host.findOneAndUpdate;
  Host.findOneAndUpdate = () => { throw new Error("Synthetic forced transaction failure"); };
  try {
    await assert.rejects(() => service.verify(a._id, validData(challenge)), /Synthetic forced transaction failure/);
  } finally {
    Host.findOneAndUpdate = originalUpdate;
  }
  assert.equal((await User.findById(a._id)).role, "pending_host");
  const rolledBack = await HostOtpChallenge.findOne({ userId: a._id });
  assert.equal(rolledBack.consumedAt, null);
  assert.equal(rolledBack.attempts, 0);
  pass("Forced failure rolls back both OTP consumption and role update");

  const verified = await Promise.allSettled([service.verify(a._id, validData(challenge)), service.verify(a._id, validData(challenge))]);
  assert.equal(verified.filter((item) => item.status === "fulfilled").length, 1);
  const account = await User.findById(a._id);
  const application = await Host.findOne({ userId: a._id });
  assert.equal(account.role, "verified_host");
  assert.equal(application.status, "approved");
  assert.equal(application.activationMethod, "email_otp");
  assert.ok(application.hostEmailVerifiedAt instanceof Date);
  assert.equal(application.reviewedAt, null);
  assert.equal(application.reviewedBy, null);
  assert.ok((await HostOtpChallenge.findOne({ userId: a._id })).consumedAt);
  await assert.rejects(() => service.verify(a._id, validData(challenge)), { code: "HOST_OTP_NOT_ELIGIBLE" });
  pass("Atomic concurrent activation, replay prevention, independent review not marked complete");

  const failing = createHostOtpService({ checkEmail: async () => true, canDeliver: () => true,
    deliver: async () => { throw new Error("Synthetic provider failure"); } });
  await assert.rejects(() => failing.request(b._id), { code: "HOST_OTP_DELIVERY_FAILED" });
  const failed = await HostOtpChallenge.findOne({ userId: b._id });
  assert.equal(failed.deliveredAt, null);
  assert.ok(failed.consumedAt);
  await assert.rejects(() => service.verify(b._id, { challengeId: failed.challengeId, otp: "123456" }), { code: "HOST_OTP_INVALID_CHALLENGE" });
  pass("Failed delivery invalidates challenge and cannot activate host");
  console.log("ALL HOST OTP DATABASE CHECKS PASSED");
} finally {
  try {
    if (connected && mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName && /^wh_hostotp_[a-f0-9]{16}$/.test(databaseName)) {
      await mongoose.connection.dropDatabase();
      pass("Temporary host OTP database removed");
    }
  } finally { await mongoose.disconnect(); }
}
