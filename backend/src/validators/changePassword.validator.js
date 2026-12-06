import { z } from "zod";

import {
  resetPasswordSchema,
} from "./passwordReset.validator.js";

// Reuse existing new password validation policy
const newPasswordSchema =
  resetPasswordSchema.shape.newPassword;

// Validate authenticated password change request
export const changePasswordSchema = z
  .strictObject({
    currentPassword: z
      .string()
      .min(1, "Current password is required")
      .refine(
        (password) =>
          Buffer.byteLength(password, "utf8") <= 72,
        "Current password must not exceed 72 bytes",
      ),

    newPassword: newPasswordSchema,

    confirmPassword: z
      .string()
      .min(1, "Please confirm your new password")
      .refine(
        (password) =>
          Buffer.byteLength(password, "utf8") <= 72,
        "Password must not exceed 72 bytes",
      ),
  })

  // Ensure both new password fields match
  .refine(
    (data) =>
      data.newPassword === data.confirmPassword,
    {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    },
  )

  // Prevent reusing the current password
  .refine(
    (data) =>
      data.currentPassword !== data.newPassword,
    {
      message:
        "New password must be different from current password",
      path: ["newPassword"],
    },
  );
