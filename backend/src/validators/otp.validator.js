import { z } from "zod";

// Validate OTP request
export const requestOtpSchema = z.strictObject({
  channel: z.literal("email"),
});

// Validate OTP verification request
export const verifyOtpSchema = z.strictObject({
  channel: z.literal("email"),

  challengeId: z.uuid(),

  otp: z.string().regex(/^\d{6}$/, "OTP must contain exactly 6 digits"),
});
