// Check whether simulated password recovery is allowed
export const isDevelopmentResetAllowed = (user) => {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.MONGODB_DB_NAME === "watthood_dev" &&
    process.env.PASSWORD_RESET_DELIVERY_MODE === "console" &&
    user._id.toString() === process.env.OTP_DEV_USER_ID &&
    user.email === "test@example.com" &&
    user.phone === "+919876543210"
  );
};

// Deliver password reset token in development
export const deliverPasswordResetToken = (user, token) => {
  if (!isDevelopmentResetAllowed(user)) {
    throw new Error("Development password recovery is disabled");
  }

  console.log("--------------------------------");
  console.log("WattHood Development Password Reset");
  console.log(`Reset token: ${token}`);
  console.log("Expires in: 15 minutes");
  console.log("--------------------------------");
};
