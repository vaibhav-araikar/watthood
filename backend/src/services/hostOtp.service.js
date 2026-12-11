import mongoose from "mongoose";
import Host from "../models/host.model.js";
import User from "../models/user.model.js";
import HostOtpChallenge from "../models/hostOtpChallenge.model.js";
import { submitHostSchema } from "../validators/host.validator.js";
import { formatHost } from "./host.service.js";
import { assertAllowedEmail, isDisposableEmail } from "../utils/emailPolicy.js";
import { getHostOtpDeliveryMode, deliverHostOtp } from "./hostOtpDelivery.service.js";
import {
  generateOtp, generateChallengeId, hashOtp, compareOtp,
  getOtpExpiry, getOtpResendTime, OTP_MAX_ATTEMPTS,
} from "../utils/otp.js";

const hostOtpError = (code, message, retryAfter) =>
  Object.assign(new Error(message), { code, retryAfter });

const pendingAccount = (userId) => ({
  _id: userId,
  role: "pending_host",
  accountStatus: "active",
  emailVerifiedAt: { $type: "date" },
});

// Validate the saved application rather than accepting client-supplied declarations
const getPendingApplication = async (userId, session) => {
  const host = await Host.findOne({ userId, status: "pending_review" })
    .session(session).lean();

  if (!host || !host.submittedAt || !host.updatedAt) {
    throw hostOtpError("HOST_OTP_NOT_ELIGIBLE", "Submit your host application first.");
  }

  const validation = submitHostSchema.safeParse({
    displayName: host.displayName,
    propertyType: host.propertyType,
    propertyAuthorization: host.propertyAuthorization,
    address: host.address,
    declarations: host.declarations,
  });

  if (!validation.success) {
    throw hostOtpError("HOST_OTP_NOT_ELIGIBLE", "Your saved application is incomplete. Contact support.");
  }

  return host;
};

// Wait for the unique index before accepting requests, even when autoIndex is disabled
let indexPromise;
const ensureIndexes = () => {
  if (!indexPromise) {
    indexPromise = HostOtpChallenge.createIndexes().catch((error) => {
      indexPromise = null;
      throw error;
    });
  }
  return indexPromise;
};

// Dependency injection is internal only, for isolated tests with no real email delivery
export const createHostOtpService = ({
  checkEmail = assertAllowedEmail,
  canDeliver = getHostOtpDeliveryMode,
  deliver = deliverHostOtp,
} = {}) => ({
  async request(userId) {
    const initialUser = await User.findOne(pendingAccount(userId)).lean();
    if (!initialUser) {
      throw hostOtpError("HOST_OTP_NOT_ELIGIBLE", "Your account is not eligible for host activation.");
    }

    // Reject disposable domains and DNS failures before creating a challenge
    await checkEmail(initialUser.email);
    if (!canDeliver(initialUser)) {
      throw hostOtpError("HOST_OTP_DELIVERY_UNAVAILABLE", "Real email delivery is not configured for this account.");
    }

    await ensureIndexes();
    let challenge;
    try {
      challenge = await mongoose.connection.transaction(async (session) => {
        const user = await User.findOne({ ...pendingAccount(userId), email: initialUser.email })
          .session(session).lean();
        if (!user) throw hostOtpError("HOST_OTP_NOT_ELIGIBLE", "Account information changed. Refresh and try again.");
        const host = await getPendingApplication(userId, session);
        const now = new Date();
        const existing = await HostOtpChallenge.findOne({ userId }).session(session);

        if (existing && existing.resendAvailableAt > now) {
          throw hostOtpError("HOST_OTP_COOLDOWN", "Please wait before requesting another code.",
            Math.ceil((existing.resendAvailableAt - now) / 1000));
        }

        const otp = generateOtp();
        const challengeId = generateChallengeId();
        const data = {
          userId,
          hostId: host._id,
          applicationUpdatedAt: host.updatedAt,
          destination: user.email,
          challengeId,
          otpHash: hashOtp(otp, challengeId),
          attempts: 0,
          maxAttempts: OTP_MAX_ATTEMPTS,
          resendAvailableAt: getOtpResendTime(),
          expiresAt: getOtpExpiry(),
          deliveredAt: null,
          consumedAt: null,
        };
        if (existing) {
          existing.set(data);
          await existing.save({ session });
        } else {
          await HostOtpChallenge.create([data], { session });
        }
        return { user, otp, challengeId, destination: user.email,
          expiresAt: data.expiresAt, resendAvailableAt: data.resendAvailableAt };
      });
    } catch (error) {
      if (error.code === 11000) {
        throw hostOtpError("HOST_OTP_CONFLICT", "Another OTP request is being processed.");
      }
      throw error;
    }

    // External delivery must never run inside a retryable MongoDB transaction
    const filter = { userId, challengeId: challenge.challengeId, consumedAt: null };
    try {
      await deliver(challenge.user, challenge);
      const result = await HostOtpChallenge.updateOne({
        ...filter, expiresAt: { $gt: new Date() },
      }, { $set: { deliveredAt: new Date() } });
      if (result.matchedCount !== 1) throw new Error("Challenge no longer active");
    } catch {
      // A failed delivery cannot be used, and the resend cooldown remains enforced
      await HostOtpChallenge.updateOne(filter, { $set: { consumedAt: new Date() } });
      throw hostOtpError("HOST_OTP_DELIVERY_FAILED", "Unable to send your code. Please try again after the resend cooldown.",
        Math.max(1, Math.ceil((challenge.resendAvailableAt - Date.now()) / 1000)));
    }

    // Never return the OTP, hash or raw user object to the client
    return {
      challengeId: challenge.challengeId,
      expiresAt: challenge.expiresAt,
      resendAvailableAt: challenge.resendAvailableAt,
    };
  },

  async verify(userId, { challengeId, otp }) {
    await ensureIndexes();
    const result = await mongoose.connection.transaction(async (session) => {
      const user = await User.findOne(pendingAccount(userId)).session(session).lean();
      if (!user) throw hostOtpError("HOST_OTP_NOT_ELIGIBLE", "Your account is not eligible for host activation.");
      if (isDisposableEmail(user.email)) {
        throw hostOtpError("DISPOSABLE_EMAIL", "Use a permanent email address to activate your host account.");
      }
      const host = await getPendingApplication(userId, session);
      const challenge = await HostOtpChallenge.findOne({
        userId, hostId: host._id, challengeId,
        destination: user.email, applicationUpdatedAt: host.updatedAt,
        consumedAt: null, deliveredAt: { $type: "date" },
      }).select("+otpHash").session(session);
      const now = new Date();
      if (!challenge || challenge.expiresAt <= now) {
        throw hostOtpError("HOST_OTP_INVALID_CHALLENGE", "The code is invalid or expired. Request a new code.");
      }
      if (challenge.attempts >= challenge.maxAttempts) {
        throw hostOtpError("HOST_OTP_ATTEMPTS_EXCEEDED", "Maximum attempts reached. Request a new code.");
      }

      const correct = compareOtp(otp, challenge.challengeId, challenge.otpHash);
      challenge.attempts += 1;
      if (!correct) {
        await challenge.save({ session });
        // Return rather than throw inside the transaction so failed attempts persist
        return { invalid: true, remainingAttempts: challenge.maxAttempts - challenge.attempts };
      }

      // Consume OTP and activate both records in the same transaction
      challenge.consumedAt = now;
      await challenge.save({ session });

      const updatedUser = await User.updateOne({ ...pendingAccount(userId), email: user.email },
        { $set: { role: "verified_host" } }, { session, runValidators: true });
      if (updatedUser.matchedCount !== 1) {
        throw hostOtpError("HOST_OTP_CONFLICT", "Account changed. Refresh and try again.");
      }
      const updatedHost = await Host.findOneAndUpdate({
        _id: host._id, userId, status: "pending_review", updatedAt: host.updatedAt,
      }, { $set: {
        status: "approved",
        activationMethod: "email_otp",
        hostEmailVerifiedAt: now,
      } }, { session, returnDocument: "after", runValidators: true }).lean();
      if (!updatedHost) throw hostOtpError("HOST_OTP_CONFLICT", "Application changed. Refresh and try again.");

      // Do not mark independent property or equipment review as completed
      return { application: formatHost(updatedHost), role: "verified_host" };
    });
    if (result.invalid) {
      throw Object.assign(hostOtpError("HOST_OTP_INCORRECT", "Incorrect verification code."), {
        remainingAttempts: result.remainingAttempts,
      });
    }
    return result;
  },
});

const service = createHostOtpService();
export const requestHostOtp = service.request;
export const verifyHostOtp = service.verify;
