import { sendGmailEmail } from "./gmail.service.js";

import { createPasswordResetEmail } from "../templates/passwordResetEmail.template.js";

// Check whether simulated password recovery is allowed
export const isDevelopmentResetAllowed = (user) => {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.MONGODB_DB_NAME === "watthood_dev" &&
    process.env.PASSWORD_RESET_DELIVERY_MODE === "console" &&
    Boolean(process.env.OTP_DEV_USER_ID) &&
    user?._id?.toString() === process.env.OTP_DEV_USER_ID &&
    user?.email === "test@example.com" &&
    user?.phone === "+919876543210"
  );
};

// Determine the allowed password reset delivery method
export const getPasswordResetDeliveryMode = (user) => {
  // Restrict password recovery to development
  if (
    !user ||
    process.env.NODE_ENV !== "development" ||
    process.env.MONGODB_DB_NAME !== "watthood_dev"
  ) {
    return null;
  }

  // Allow recovery only for active email-verified accounts
  if (user.accountStatus !== "active" || !user.emailVerifiedAt || !user.email) {
    return null;
  }

  // Allow Gmail delivery to registered users
  if (
    process.env.PASSWORD_RESET_DELIVERY_MODE === "gmail_dev" &&
    process.env.GMAIL_USER?.trim() &&
    process.env.GMAIL_APP_PASSWORD?.trim() &&
    process.env.PASSWORD_RESET_FRONTEND_URL?.trim()
  ) {
    return "gmail";
  }

  // Retain restricted console delivery
  if (isDevelopmentResetAllowed(user)) {
    return "console";
  }

  return null;
};

// Deliver password reset token in development
export const deliverPasswordResetToken = async (user, token) => {
  const deliveryMode = getPasswordResetDeliveryMode(user);

  if (!deliveryMode) {
    throw new Error("Development password recovery is disabled");
  }

  // Validate password reset token
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid password reset token");
  }

  // Send real password reset email using Gmail
  if (deliveryMode === "gmail") {
    const email = createPasswordResetEmail(token);

    const result = await sendGmailEmail({
      to: user.email,
      ...email,
    });

    console.log("WattHood password reset email request accepted");
    console.log("Message ID:", result.messageId);

    return true;
  }

  // Deliver reset token to restricted development account
  if (deliveryMode === "console") {
    console.log("--------------------------------");
    console.log("WattHood Development Password Reset");
    console.log(`Reset token: ${token}`);
    console.log("Expires in: 15 minutes");
    console.log("--------------------------------");

    return true;
  }

  return false;
};
