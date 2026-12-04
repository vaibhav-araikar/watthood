import OtpChallenge from "../models/otpChallenge.model.js";

import { sendEmail } from "./email.service.js";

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

  if (!["email", "phone"].includes(channel)) {
    return null;
  }

  const testEmail = process.env.EMAIL_TEST_TO?.trim().toLowerCase();

  // Allow real email delivery to configured test email
  if (
    channel === "email" &&
    process.env.OTP_EMAIL_DELIVERY_MODE === "resend_test" &&
    process.env.RESEND_API_KEY &&
    process.env.EMAIL_FROM &&
    testEmail &&
    user.email === testEmail
  ) {
    return "resend";
  }

  // Retain existing restricted console delivery
  if (isDevelopmentOtpAllowed(user)) {
    return "console";
  }

  return null;
};

// Deliver account verification OTP
export const deliverAccountOtp = async (user, challenge) => {
  const { channel, challengeId, destination, otp } = challenge;

  try {
    const deliveryMode = getOtpDeliveryMode(user, channel);

    const expectedDestination = channel === "email" ? user.email : user.phone;

    // Prevent delivery to an unauthorized destination
    if (!deliveryMode || destination !== expectedDestination) {
      throw new Error("OTP delivery is unavailable");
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
      await deliverOtp(user, channel, otp);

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
