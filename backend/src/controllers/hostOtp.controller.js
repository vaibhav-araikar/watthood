import mongoose from "mongoose";
import { requestHostOtpSchema, verifyHostOtpSchema } from "../validators/hostOtp.validator.js";
import { requestHostOtp, verifyHostOtp } from "../services/hostOtp.service.js";

// Preserve the current local-development boundary for real OTP delivery
export const requireLocalHostOtp = (req, res, next) => {
  if (process.env.NODE_ENV !== "development" ||
      process.env.MONGODB_DB_NAME !== "watthood_dev" ||
      mongoose.connection.name !== "watthood_dev" ||
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress)) {
    return res.status(403).json({ success: false, message: "Host email verification is unavailable in this environment." });
  }
  next();
};

const handleError = (error, res, next) => {
  const statuses = {
    INVALID_EMAIL_DOMAIN: 400, DISPOSABLE_EMAIL: 400,
    EMAIL_DOMAIN_NOT_ACCEPTING_MAIL: 400, EMAIL_DNS_UNAVAILABLE: 503,
    HOST_OTP_NOT_ELIGIBLE: 409, HOST_OTP_CONFLICT: 409,
    HOST_OTP_COOLDOWN: 429, HOST_OTP_ATTEMPTS_EXCEEDED: 429,
    HOST_OTP_DELIVERY_UNAVAILABLE: 503, HOST_OTP_DELIVERY_FAILED: 502,
    HOST_OTP_INVALID_CHALLENGE: 400, HOST_OTP_INCORRECT: 400,
  };
  if (!Object.hasOwn(statuses, error.code)) return next(error);
  if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
  return res.status(statuses[error.code]).json({
    success: false, code: error.code, message: error.message,
    ...(error.retryAfter !== undefined && { retryAfter: error.retryAfter }),
    ...(error.remainingAttempts !== undefined && { remainingAttempts: error.remainingAttempts }),
  });
};

export const requestMyHostOtp = async (req, res, next) => {
  try {
    if (!requestHostOtpSchema.safeParse(req.body === undefined ? {} : req.body).success) {
      return res.status(400).json({ success: false, message: "Invalid host OTP request." });
    }
    const data = await requestHostOtp(req.auth.userId);
    return res.status(200).json({ success: true, message: "Host activation code sent to your registered email.", data });
  } catch (error) { return handleError(error, res, next); }
};

export const verifyMyHostOtp = async (req, res, next) => {
  try {
    const parsed = verifyHostOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: "Invalid host verification code or challenge." });
    }
    const data = await verifyHostOtp(req.auth.userId, parsed.data);
    return res.status(200).json({ success: true, message: "Host account activated. Charger verification is still required.", data });
  } catch (error) { return handleError(error, res, next); }
};
