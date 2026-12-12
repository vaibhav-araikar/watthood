import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import User from "../models/user.model.js";
import AuthSession from "../models/authSession.model.js";
import PasswordReset from "../models/passwordReset.model.js";
import OtpChallenge from "../models/otpChallenge.model.js";
import HostOtpChallenge from "../models/hostOtpChallenge.model.js";
import EmailChangeChallenge from "../models/emailChangeChallenge.model.js";
import { comparePassword } from "../utils/password.js";
import { assertAllowedEmail, isDisposableEmail } from "../utils/emailPolicy.js";
import { generateOtp, generateChallengeId, hashOtp, compareOtp, getOtpSecret, getOtpExpiry, getOtpResendTime, OTP_MAX_ATTEMPTS } from "../utils/otp.js";
import { getEmailChangeDeliveryMode, deliverEmailChangeOtp, notifyEmailChanged } from "./emailChangeDelivery.service.js";

const fail = (code, message, status = 400, extra = {}) =>
  Object.assign(new Error(message), { code, status, ...extra });

const activeUser = (userId) => ({ _id: userId, accountStatus: "active", emailVerifiedAt: { $type: "date" } });
const activeSession = (userId, sessionId) => ({ _id: sessionId, userId, revokedAt: null, expiresAt: { $gt: new Date() } });
const sessionError = () => fail("EMAIL_CHANGE_SESSION_INVALID", "Your session has changed. Sign in again.", 401);
const invalidChallenge = () => fail("EMAIL_CHANGE_INVALID", "Codes are invalid or expired. Start verification again.");
const fingerprint = (passwordHash) => createHmac("sha256", getOtpSecret()).update(JSON.stringify(["email-change-credentials", passwordHash])).digest("hex");
const otpContext = (challengeId, purpose) => `email-change:${purpose}:${challengeId}`;

// Only internal tests can inject a fake delivery provider
export const createEmailChangeService = ({ checkEmail = assertAllowedEmail, canDeliver = getEmailChangeDeliveryMode, deliver = deliverEmailChangeOtp, notify = notifyEmailChanged } = {}) => ({
  async request(userId, sessionId, { currentPassword, newEmail }) {
    const initial = await User.findOne(activeUser(userId)).select("+passwordHash").lean();
    if (!initial || !await AuthSession.exists(activeSession(userId, sessionId))) throw sessionError();
    if (!await comparePassword(currentPassword, initial.passwordHash)) {
      throw fail("INCORRECT_PASSWORD", "Current password is incorrect.");
    }
    if (initial.email === newEmail) throw fail("EMAIL_UNCHANGED", "Enter a different email address.");
    // Never send codes to disposable addresses, even on existing accounts
    if (isDisposableEmail(initial.email)) {
      throw fail("EMAIL_CHANGE_RECOVERY_REQUIRED", "Your existing email is no longer eligible. Contact support for account recovery.", 403);
    }
    await checkEmail(initial.email);
    await checkEmail(newEmail);
    if (!canDeliver(initial.email) || !canDeliver(newEmail)) {
      throw fail("EMAIL_CHANGE_DELIVERY_UNAVAILABLE", "Real email delivery to both addresses is required.", 503);
    }
    let challenge;
    try {
      challenge = await mongoose.connection.transaction(async (session) => {
        // Lock user credentials against login, password reset and concurrent changes
        const user = await User.findOneAndUpdate({ ...activeUser(userId), email: initial.email,
          passwordHash: initial.passwordHash, emailVerifiedAt: initial.emailVerifiedAt },
        { $inc: { __v: 1 } }, { session, returnDocument: "after" }).lean();
        if (!user) throw sessionError();
        const locked = await AuthSession.updateOne(activeSession(userId, sessionId), { $inc: { __v: 1 } }, { session });
        if (locked.matchedCount !== 1) throw sessionError();
        if (await User.exists({ email: newEmail }).session(session)) {
          throw fail("EMAIL_UNAVAILABLE", "This email address cannot be used.", 409);
        }
        const existing = await EmailChangeChallenge.findOne({ userId }).session(session);
        if (existing && existing.resendAvailableAt > new Date()) {
          throw fail("EMAIL_CHANGE_COOLDOWN", "Please wait before requesting more codes.", 429, {
            retryAfter: Math.max(1, Math.ceil((existing.resendAvailableAt - Date.now()) / 1000)),
          });
        }
        const challengeId = generateChallengeId();
        const oldCode = generateOtp();
        let newCode = generateOtp();
        while (newCode === oldCode) newCode = generateOtp();
        const data = { userId, sessionId, challengeId, oldEmail: initial.email, newEmail,
          emailVerifiedAt: initial.emailVerifiedAt, credentialFingerprint: fingerprint(initial.passwordHash),
          oldOtpHash: hashOtp(oldCode, otpContext(challengeId, "current")),
          newOtpHash: hashOtp(newCode, otpContext(challengeId, "new")),
          attempts: 0, expiresAt: getOtpExpiry(), resendAvailableAt: getOtpResendTime(), deliveredAt: null, consumedAt: null };
        if (existing) { existing.set(data); await existing.save({ session }); }
        else await EmailChangeChallenge.create([data], { session });
        return { ...data, oldCode, newCode };
      });
    } catch (error) {
      if (error.code === 11000) throw fail("EMAIL_CHANGE_CONFLICT", "Another request is in progress. Try again later.", 409);
      throw error;
    }
    const filter = { userId, sessionId, challengeId: challenge.challengeId, consumedAt: null };
    // External delivery occurs outside the transaction to avoid duplicate sends on retry
    try {
      await Promise.all([
        deliver(challenge.oldEmail, challenge.oldCode, "current"),
        deliver(challenge.newEmail, challenge.newCode, "new"),
      ]);
      const result = await EmailChangeChallenge.updateOne({ ...filter, expiresAt: { $gt: new Date() } }, { $set: { deliveredAt: new Date() } });
      if (result.matchedCount !== 1) throw new Error("Challenge changed");
    } catch {
      await EmailChangeChallenge.updateOne(filter, { $set: { consumedAt: new Date() } });
      throw fail("EMAIL_CHANGE_DELIVERY_FAILED", "Unable to deliver both codes. Request new codes after the cooldown.", 502, {
        retryAfter: Math.max(1, Math.ceil((challenge.resendAvailableAt - Date.now()) / 1000)),
      });
    }
    return { challengeId: challenge.challengeId, expiresAt: challenge.expiresAt, resendAvailableAt: challenge.resendAvailableAt };
  },

  async verify(userId, sessionId, { challengeId, currentEmailOtp, newEmailOtp }) {
    let result;
    try {
      result = await mongoose.connection.transaction(async (session) => {
        const user = await User.findOne(activeUser(userId)).select("+passwordHash").session(session).lean();
        if (!user || !await AuthSession.exists(activeSession(userId, sessionId)).session(session)) throw sessionError();
        const challenge = await EmailChangeChallenge.findOne({ userId, sessionId, challengeId, oldEmail: user.email,
          emailVerifiedAt: user.emailVerifiedAt, consumedAt: null, deliveredAt: { $type: "date" } })
          .select("+oldOtpHash +newOtpHash +credentialFingerprint").session(session);
        const now = new Date();
        if (!challenge || challenge.expiresAt <= now || challenge.credentialFingerprint !== fingerprint(user.passwordHash)) throw invalidChallenge();
        if (isDisposableEmail(challenge.oldEmail) || isDisposableEmail(challenge.newEmail)) throw invalidChallenge();
        if (challenge.attempts >= OTP_MAX_ATTEMPTS) throw fail("EMAIL_CHANGE_ATTEMPTS", "Maximum attempts reached. Request new codes.", 429);
        const oldCorrect = compareOtp(currentEmailOtp, otpContext(challengeId, "current"), challenge.oldOtpHash);
        const newCorrect = compareOtp(newEmailOtp, otpContext(challengeId, "new"), challenge.newOtpHash);
        challenge.attempts += 1;
        if (!oldCorrect || !newCorrect) {
          await challenge.save({ session });
          // Return rather than throw so incorrect attempts persist
          return { invalid: true, remainingAttempts: OTP_MAX_ATTEMPTS - challenge.attempts };
        }
        // Unique user email index remains the final duplicate-email guard
        const changed = await User.updateOne({ ...activeUser(userId), email: user.email,
          emailVerifiedAt: user.emailVerifiedAt, passwordHash: user.passwordHash },
        { $set: { email: challenge.newEmail, emailVerifiedAt: now }, $inc: { __v: 1 } }, { session, runValidators: true });
        if (changed.matchedCount !== 1) throw sessionError();
        const locked = await AuthSession.updateOne(activeSession(userId, sessionId), { $inc: { __v: 1 } }, { session });
        if (locked.matchedCount !== 1) throw sessionError();
        challenge.consumedAt = now;
        await challenge.save({ session });
        await AuthSession.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: now, revokeReason: "email_change" } }, { session, runValidators: true });
        await PasswordReset.deleteMany({ userId }, { session });
        await OtpChallenge.deleteMany({ userId }, { session });
        await HostOtpChallenge.deleteMany({ userId }, { session });
        return { oldEmail: user.email };
      });
    } catch (error) {
      if (error.code === 11000) throw fail("EMAIL_UNAVAILABLE", "This email address cannot be used.", 409);
      throw error;
    }
    if (result.invalid) throw fail("EMAIL_CHANGE_INCORRECT", "One or both codes are incorrect.", 400, { remainingAttempts: result.remainingAttempts });
    // Notification failure must not undo an already committed email change
    let notificationSent = false;
    try { await notify(result.oldEmail); notificationSent = true; }
    catch { console.error("WattHood email change notification failed"); }
    return { requiresLogin: true, notificationSent };
  },
});

const service = createEmailChangeService();
export const requestEmailChange = service.request;
export const verifyEmailChange = service.verify;
