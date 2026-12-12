import mongoose from "mongoose";
import { getOtpDeliveryMode } from "./accountOtpDelivery.service.js";
import { sendGmailEmail } from "./gmail.service.js";
import { sendEmail } from "./email.service.js";
import { isDisposableEmail } from "../utils/emailPolicy.js";

// Keep development-only restrictions; never use console OTP for email changes
export const getEmailChangeDeliveryMode = (email) => {
  if (mongoose.connection.name !== "watthood_dev" || isDisposableEmail(email)) return null;
  const mode = getOtpDeliveryMode({ email }, "email");
  return ["gmail", "resend"].includes(mode) ? mode : null;
};

const send = async (to, message) => {
  const mode = getEmailChangeDeliveryMode(to);
  if (!mode) throw new Error("Real email delivery unavailable");
  const provider = mode === "gmail" ? sendGmailEmail : sendEmail;
  await provider({ to, ...message });
};

export const deliverEmailChangeOtp = (to, code, purpose) => {
  if (!/^\d{6}$/.test(code) || !["current", "new"].includes(purpose)) {
    throw new Error("Invalid email change message");
  }
  const label = purpose === "current" ? "current email authorization" : "new email verification";
  return send(to, {
    subject: `WattHood ${label} code`,
    text: `Your WattHood ${label} code is ${code}. Expires in 5 minutes. Do not share this code. If you did not request an email change, ignore this message.`,
  });
};

// Notify the old mailbox without disclosing the new address
export const notifyEmailChanged = (to) => send(to, {
  subject: "Your WattHood email address has changed",
  text: "Your registered WattHood email address was changed and previous sessions were revoked. If you did not authorize this change, contact WattHood support immediately.",
});
