import { randomBytes, createHash } from "node:crypto";

export const REFRESH_TOKEN_EXPIRY = 30 * 24 * 60 * 60 * 1000;

// Limit token history growth per session
export const MAX_SESSION_ROTATIONS = 5000;

// Generate a secure random refresh token
export const generateRefreshToken = (sessionId) => {
  const id = sessionId.toString();

  if (!/^[a-f0-9]{24}$/.test(id)) {
    throw new Error("Invalid session ID");
  }

  const secret = randomBytes(32).toString("hex");

  return `${id}.${secret}`;
};

// Extract session ID from refresh token
export const getSessionId = (token) => {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{24}\.[a-f0-9]{64}$/.test(token)
  ) {
    return null;
  }

  return token.split(".")[0];
};

// Convert refresh token into a secure hash
export const hashRefreshToken = (token) => {
  if (!getSessionId(token)) {
    throw new Error("Invalid refresh token");
  }

  return createHash("sha256").update(token).digest("hex");
};

// Calculate refresh session expiry date
export const getRefreshTokenExpiry = () => {
  return new Date(Date.now() + REFRESH_TOKEN_EXPIRY);
};
