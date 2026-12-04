import {
  requestOtpSchema,
  verifyOtpSchema,
} from "../validators/otp.validator.js";

import { requestOtp, verifyOtp } from "../services/otp.service.js";

import {
  getOtpDeliveryMode,
  deliverAccountOtp,
} from "../services/accountOtpDelivery.service.js";

// Restrict simulated OTP endpoints to local development
export const requireDevelopmentOtp = (req, res, next) => {
  const isLocalRequest = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
    req.socket.remoteAddress,
  );

  const channel = req.body?.channel;

  if (!["email", "phone"].includes(channel)) {
    return res.status(400).json({
      success: false,
      message: "Invalid OTP channel",
    });
  }

  const deliveryMode = getOtpDeliveryMode(req.user, channel);

  // // Debug OTP delivery configuration
  // console.log("OTP Delivery Debug:", {
  //   isLocalRequest,

  //   remoteAddress: req.socket.remoteAddress,

  //   channel,

  //   userEmailAvailable: Boolean(req.user?.email),

  //   emailMatches:
  //     Boolean(process.env.EMAIL_TEST_TO?.trim()) &&
  //     req.user?.email?.trim().toLowerCase() ===
  //       process.env.EMAIL_TEST_TO?.trim().toLowerCase(),

  //   environment: process.env.NODE_ENV,

  //   database: process.env.MONGODB_DB_NAME,

  //   emailMode: process.env.OTP_EMAIL_DELIVERY_MODE,

  //   apiKeyConfigured: Boolean(process.env.RESEND_API_KEY),

  //   senderConfigured: Boolean(process.env.EMAIL_FROM),

  //   deliveryMode,
  // });

  if (!isLocalRequest || !deliveryMode) {
    return res.status(403).json({
      success: false,
      message:
        channel === "email"
          ? "Email OTP delivery is unavailable for this account"
          : "Mobile OTP delivery is currently unavailable",
    });
  }

  next();
};

// Handle OTP generation and resend request
export const sendOtp = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Validate incoming request
    const result = requestOtpSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP request",
      });
    }

    const { channel } = result.data;

    // Generate OTP challenge
    const challenge = await requestOtp(req.auth.userId, channel);

    if (challenge.status === "already_verified") {
      return res.status(200).json({
        success: true,
        message: "Already verified",
      });
    }

    if (challenge.status === "cooldown") {
      res.set("Retry-After", String(challenge.retryAfter));

      return res.status(429).json({
        success: false,
        message: "Please wait before requesting another OTP",
        retryAfter: challenge.retryAfter,
      });
    }

    if (challenge.status === "account_unavailable") {
      return res.status(401).json({
        success: false,
        message: "Account unavailable",
      });
    }

    if (challenge.status === "request_conflict") {
      return res.status(409).json({
        success: false,
        message: "Another OTP request is being processed",
      });
    }

    if (challenge.status !== "created") {
      throw new Error("Unexpected OTP challenge status");
    }

    // Deliver OTP through development delivery service
    const isDelivered = await deliverAccountOtp(req.user, challenge);

    if (!isDelivered) {
      res.set("Retry-After", "60");

      return res.status(502).json({
        success: false,
        message:
          "Unable to send verification code. Please try again after 60 seconds.",
      });
    }

    const deliveryMode = getOtpDeliveryMode(req.user, channel);

    return res.status(200).json({
      success: true,
      message:
        deliveryMode === "console"
          ? "Development OTP generated"
          : "Verification code sent successfully",

      data: {
        channel: challenge.channel,
        challengeId: challenge.challengeId,
        expiresAt: challenge.expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Handle OTP verification request
export const confirmOtp = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Validate incoming OTP
    const result = verifyOtpSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP verification request",
      });
    }

    const { channel, challengeId, otp } = result.data;

    // Verify OTP using authentication service
    const verification = await verifyOtp(
      req.auth.userId,
      channel,
      challengeId,
      otp,
    );

    if (verification.status === "verified") {
      return res.status(200).json({
        success: true,
        message: `${channel === "email" ? "Email" : "Mobile"} verified successfully`,
        data: {
          emailVerified: verification.emailVerified,
          phoneVerified: verification.phoneVerified,
          verificationRequired: verification.verificationRequired,
        },
      });
    }

    if (verification.status === "already_verified") {
      return res.status(200).json({
        success: true,
        message: "Already verified",
      });
    }

    if (verification.status === "account_unavailable") {
      return res.status(401).json({
        success: false,
        message: "Account unavailable",
      });
    }

    if (verification.status === "attempts_exceeded") {
      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts reached",
      });
    }

    if (verification.status === "invalid_otp") {
      return res.status(400).json({
        success: false,
        message: "Incorrect OTP",
        remainingAttempts: verification.remainingAttempts,
      });
    }

    return res.status(400).json({
      success: false,
      message: "OTP challenge is invalid or expired",
    });
  } catch (error) {
    next(error);
  }
};
