import OtpChallenge from "../models/otpChallenge.model.js";

import { isDisposableEmail } from "../utils/emailPolicy.js";

import { sendEmail } from "./email.service.js";

import { sendGmailEmail } from "./gmail.service.js";

import { createOtpEmail } from "../templates/otpEmail.template.js";

import { isDevelopmentOtpAllowed, deliverOtp } from "./otpDelivery.service.js";

// Determine the allowed OTP delivery method
export const getOtpDeliveryMode = (user, channel) => {
  if (
    !user ||
    process.env.NODE_ENV !== "development" ||
    process.env.MONGODB_DB_NAME !== "watthood_dev"
  ) {
    return null;
  }

  // Allow only email OTP
  if (channel !== "email") {
    return null;
  }

  // Retain existing restricted console delivery
  if (isDevelopmentOtpAllowed(user)) {
    return "console";
  }

  // Allow Gmail delivery to registered users
  if (
    process.env.OTP_EMAIL_DELIVERY_MODE === "gmail_dev" &&
    process.env.GMAIL_USER?.trim() &&
    process.env.GMAIL_APP_PASSWORD?.trim() &&
    user.email
  ) {
    return "gmail";
  }

  const testEmail = process.env.EMAIL_TEST_TO?.trim().toLowerCase();

  // Allow real email delivery to configured test email
  if (
    process.env.OTP_EMAIL_DELIVERY_MODE === "resend_test" &&
    process.env.RESEND_API_KEY &&
    process.env.EMAIL_FROM &&
    testEmail &&
    user.email === testEmail
  ) {
    return "resend";
  }

  return null;
};

// Deliver account verification OTP
export const deliverAccountOtp = async (user, challenge) => {
  const { channel, challengeId, destination, otp } = challenge;

  try {
    const deliveryMode = getOtpDeliveryMode(user, channel);

    const expectedDestination = user.email;

    // Prevent delivery to an unauthorized destination
    if (!deliveryMode || destination !== expectedDestination) {
      throw new Error("OTP delivery is unavailable");
    }

    // Reject blocked domains even if a caller bypasses controller validation
    if (deliveryMode !== "console" && isDisposableEmail(destination)) {
      throw new Error("Disposable email delivery is blocked");
    }

    // Send real email OTP using Gmail
    if (deliveryMode === "gmail") {
      const email = createOtpEmail(otp);

      const result = await sendGmailEmail({
        to: destination,
        ...email,
      });

      console.log("WattHood Gmail OTP request accepted");
      console.log("Message ID:", result.messageId);

      return true;
    }

    // Send real email OTP
    if (deliveryMode === "resend") {
      const email = createOtpEmail(otp);

      const result = await sendEmail({
        to: destination,
        ...email,
      });

      console.log("WattHood email OTP request accepted");
      console.log("Message ID:", result.messageId);

      return true;
    }

    // Send development console OTP
    if (deliveryMode === "console") {
      await deliverOtp(user, "email", otp);

      return true;
    }

    return false;
  } catch {
    // Invalidate the challenge if delivery fails
    await OtpChallenge.updateOne(
      {
        userId: user._id,
        channel,
        challengeId,
        consumedAt: null,
      },
      {
        $set: {
          consumedAt: new Date(),
        },
      },
    );

    console.error("WattHood OTP delivery failed");

    return false;
  }
};
