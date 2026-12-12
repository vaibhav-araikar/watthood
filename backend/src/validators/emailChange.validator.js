import { z } from "zod";

// Match existing password byte limits without altering the password
export const requestEmailChangeSchema = z.object({
  newEmail: z.string().trim().toLowerCase().max(254).email(),
  currentPassword: z.string().min(1).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 bytes",
  ),
}).strict();

const otp = z.string().regex(/^\d{6}$/, "Enter a six-digit code");

export const verifyEmailChangeSchema = z.object({
  challengeId: z.string().uuid(),
  currentEmailOtp: otp,
  newEmailOtp: otp,
}).strict();
