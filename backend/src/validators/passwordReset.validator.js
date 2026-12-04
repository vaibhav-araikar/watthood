import { z } from "zod";

import { isValidResetToken } from "../utils/passwordReset.js";

const MIN_PASSWORD_LENGTH = ["development", "test"].includes(
  process.env.NODE_ENV,
)
  ? 8
  : 15;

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
      .min(
        MIN_PASSWORD_LENGTH,
        `Password must contain at least ${MIN_PASSWORD_LENGTH} characters`,
      )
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
