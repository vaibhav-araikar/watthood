import { z } from "zod";

// Validate OTP request
export const requestOtpSchema = z.strictObject({
  channel: z.enum(["email", "phone"]),
});

// Validate OTP verification request
export const verifyOtpSchema = z.strictObject({
  channel: z.enum(["email", "phone"]),

  challengeId: z.uuid(),

  otp: z.string().regex(/^\d{6}$/, "OTP must contain exactly 6 digits"),
});
