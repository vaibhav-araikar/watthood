import { randomBytes, createHash } from "node:crypto";

export const RESET_TOKEN_EXPIRY = 15 * 60 * 1000;

export const RESET_REQUEST_COOLDOWN = 60 * 1000;

// Generate a secure password reset token
export const generateResetToken = () => {
  return randomBytes(32).toString("hex");
};

// Validate password reset token format
export const isValidResetToken = (token) => {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
};

// Convert reset token into a secure hash
export const hashResetToken = (token) => {
  if (!isValidResetToken(token)) {
    throw new Error("Invalid password reset token");
  }

  return createHash("sha256").update(token).digest("hex");
};

// Calculate password reset token expiry
export const getResetTokenExpiry = () => {
  return new Date(Date.now() + RESET_TOKEN_EXPIRY);
};
