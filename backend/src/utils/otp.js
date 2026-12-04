import {
  randomInt,
  randomUUID,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

export const OTP_LENGTH = 6;

export const OTP_EXPIRY = 5 * 60 * 1000;

export const OTP_RESEND_COOLDOWN = 60 * 1000;

export const OTP_MAX_ATTEMPTS = 5;

// Get and validate OTP secret
export const getOtpSecret = () => {
  const secret = process.env.OTP_HASH_SECRET;

  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error("Invalid OTP_HASH_SECRET");
  }

  return Buffer.from(secret, "hex");
};

// Generate a secure 6-digit OTP
export const generateOtp = () => {
  return randomInt(0, 1000000).toString().padStart(OTP_LENGTH, "0");
};

// Generate unique OTP challenge ID
export const generateChallengeId = () => {
  return randomUUID();
};

// Validate OTP format
export const isValidOtp = (otp) => {
  return typeof otp === "string" && /^\d{6}$/.test(otp);
};

// Convert OTP into a secure HMAC hash
export const hashOtp = (otp, challengeId) => {
  if (!isValidOtp(otp)) {
    throw new Error("Invalid OTP");
  }

  if (typeof challengeId !== "string" || challengeId.length === 0) {
    throw new Error("Invalid challenge ID");
  }

  return createHmac("sha256", getOtpSecret())
    .update(JSON.stringify([challengeId, otp]))
    .digest("hex");
};

// Compare entered OTP with stored hash
export const compareOtp = (otp, challengeId, storedHash) => {
  if (
    !isValidOtp(otp) ||
    typeof challengeId !== "string" ||
    challengeId.length === 0 ||
    typeof storedHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(storedHash)
  ) {
    return false;
  }

  const enteredHash = hashOtp(otp, challengeId);

  return timingSafeEqual(
    Buffer.from(enteredHash, "hex"),
    Buffer.from(storedHash, "hex"),
  );
};

// Calculate OTP expiry time
export const getOtpExpiry = () => {
  return new Date(Date.now() + OTP_EXPIRY);
};

// Calculate next allowed resend time
export const getOtpResendTime = () => {
  return new Date(Date.now() + OTP_RESEND_COOLDOWN);
};
