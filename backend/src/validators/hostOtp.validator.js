import { z } from "zod";

// Request OTP only for the authenticated host account
export const requestHostOtpSchema = z.object({}).strict();

// Validate host-specific OTP verification information
export const verifyHostOtpSchema = z.object({
  challengeId: z.string().uuid(),
  otp: z.string().regex(/^[0-9]{6}$/, "Enter a valid 6-digit OTP"),
}).strict();
