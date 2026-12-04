import { z } from "zod";

import { isValidResetToken } from "../utils/passwordReset.js";

// Validate forgot password request
export const forgotPasswordSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});

// Validate password reset request
export const resetPasswordSchema = z
  .strictObject({
    token: z.string().refine(isValidResetToken, "Invalid password reset token"),

    newPassword: z
      .string()
      .min(15, "Password must contain at least 15 characters")
      .refine(
        (password) => Buffer.byteLength(password, "utf8") <= 72,

        "Password must not exceed 72 bytes",
      ),

    confirmPassword: z.string().min(1, "Confirm password is required"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
