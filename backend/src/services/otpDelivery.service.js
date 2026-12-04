// Check whether simulated OTP delivery is allowed
export const isDevelopmentOtpAllowed = (user) => {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.MONGODB_DB_NAME === "watthood_dev" &&
    process.env.OTP_DELIVERY_MODE === "console" &&
    user._id.toString() === process.env.OTP_DEV_USER_ID &&
    user.email === "test@example.com" &&
    user.phone === "+919876543210"
  );
};

// Deliver OTP in local development environment
export const deliverOtp = (user, channel, otp) => {
  if (!isDevelopmentOtpAllowed(user)) {
    throw new Error("Simulated OTP delivery is disabled");
  }

  console.log("--------------------------------");
  console.log("WattHood Development OTP");
  console.log(`Channel: ${channel}`);
  console.log(`OTP: ${otp}`);
  console.log("Expires in: 5 minutes");
  console.log("--------------------------------");
};
