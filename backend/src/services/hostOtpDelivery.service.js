import mongoose from "mongoose";
import { getOtpDeliveryMode } from "./accountOtpDelivery.service.js";
import { sendEmail } from "./email.service.js";
import { sendGmailEmail } from "./gmail.service.js";

// Keep existing development restrictions and forbid console activation
export const getHostOtpDeliveryMode = (user) => {
  if (mongoose.connection.name !== "watthood_dev") return null;
  const mode = getOtpDeliveryMode(user, "email");
  return mode === "gmail" || mode === "resend" ? mode : null;
};

// Send a host-specific email without logging the OTP
export const deliverHostOtp = async (user, challenge) => {
  const mode = getHostOtpDeliveryMode(user);
  if (!mode || challenge.destination !== user.email) {
    throw new Error("Host email delivery is unavailable");
  }

  const message = {
    to: challenge.destination,
    subject: "WattHood host activation code",
    text: `Your WattHood host activation code is ${challenge.otp}. It expires in 5 minutes. Do not share this code. If you did not request it, ignore this email.`,
    html: `<p>Your WattHood host activation code is:</p><h2>${challenge.otp}</h2><p>It expires in 5 minutes. Do not share this code. If you did not request it, ignore this email.</p>`,
  };

  if (mode === "gmail") {
    await sendGmailEmail(message);
  } else {
    await sendEmail(message);
  }
};
