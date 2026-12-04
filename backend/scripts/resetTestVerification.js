import "dotenv/config";
import mongoose from "mongoose";

import User from "../src/models/user.model.js";
import AuthSession from "../src/models/authSession.model.js";
import OtpChallenge from "../src/models/otpChallenge.model.js";

const TEST_USER_ID = "6b113e48bc57652ac0d58fd7";

// Allow execution only in development
if (
  process.env.NODE_ENV !== "development" ||
  process.env.MONGODB_DB_NAME !== "watthood_dev" ||
  process.env.OTP_DEV_USER_ID !== TEST_USER_ID ||
  !process.argv.includes("--confirm")
) {
  throw new Error("Development reset is not allowed");
}

try {
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: "watthood_dev",
  });

  await mongoose.connection.transaction(async (session) => {
    // Find only the dummy test account
    const user = await User.findOne({
      _id: TEST_USER_ID,
      email: "test@example.com",
      phone: "+919876543210",
    }).session(session);

    if (!user) {
      throw new Error("Test user not found");
    }

    // Reset mobile verification
    user.phoneVerifiedAt = null;

    await user.save({ session });

    // Remove previous mobile OTP challenges
    await OtpChallenge.deleteMany(
      {
        userId: user._id,
        channel: "phone",
      },
      { session },
    );

    // Revoke existing authentication sessions
    await AuthSession.updateMany(
      {
        userId: user._id,
        revokedAt: null,
      },
      {
        $set: {
          revokedAt: new Date(),
          revokeReason: "logout_all",
        },
      },
      { session },
    );
  });

  console.log("Test mobile verification reset successfully");
} catch (error) {
  console.error("Reset failed:", error.name);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
