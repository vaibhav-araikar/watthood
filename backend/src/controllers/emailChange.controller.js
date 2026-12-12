import mongoose from "mongoose";
import { requestEmailChangeSchema, verifyEmailChangeSchema } from "../validators/emailChange.validator.js";
import { requestEmailChange, verifyEmailChange } from "../services/emailChange.service.js";
import { clearRefreshCookieForSession } from "../utils/cookies.js";

// Preserve current development-only real email delivery constraints
export const requireEmailChangeDevelopment = (req, res, next) => {
  if (process.env.NODE_ENV !== "development" || process.env.MONGODB_DB_NAME !== "watthood_dev" ||
      mongoose.connection.name !== "watthood_dev" || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress)) {
    return res.status(403).json({ success: false, message: "Email change is unavailable in this environment." });
  }
  next();
};

const handleError = (error, res, next) => {
  if (!Number.isInteger(error.status) || ![400, 401, 403, 409, 429, 502, 503].includes(error.status) ||
      typeof error.code !== "string" || !/^(EMAIL_|INVALID_EMAIL_DOMAIN$|DISPOSABLE_EMAIL$|INCORRECT_PASSWORD$)/.test(error.code)) return next(error);
  if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
  return res.status(error.status).json({ success: false, code: error.code, message: error.message,
    ...(error.retryAfter !== undefined && { retryAfter: error.retryAfter }),
    ...(error.remainingAttempts !== undefined && { remainingAttempts: error.remainingAttempts }) });
};

export const sendEmailChangeCodes = async (req, res, next) => {
  try {
    const parsed = requestEmailChangeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid new email and current password." });
    const data = await requestEmailChange(req.auth.userId, req.auth.sessionId, parsed.data);
    return res.status(200).json({ success: true, data });
  } catch (error) { return handleError(error, res, next); }
};

export const confirmEmailChange = async (req, res, next) => {
  try {
    const parsed = verifyEmailChangeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: "Enter both six-digit verification codes." });
    const data = await verifyEmailChange(req.auth.userId, req.auth.sessionId, parsed.data);
    clearRefreshCookieForSession(req, res, req.auth.sessionId);
    return res.status(200).json({ success: true, data });
  } catch (error) { return handleError(error, res, next); }
};
