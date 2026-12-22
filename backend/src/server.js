import { startup } from "./config/startup.js";
import mongoose from "mongoose";
import User from "./models/user.model.js";
import { getAccessTokenSecret } from "./utils/jwt.js";
import AuthSession from "./models/authSession.model.js";
import PasswordReset from "./models/passwordReset.model.js";
import NotificationPreference from "./models/notificationPreference.model.js";
import AccountPreference from "./models/accountPreference.model.js";
import Vehicle from "./models/vehicle.model.js";
import Host from "./models/host.model.js";
import Charger from "./models/charger.model.js";
import Notification from "./models/notification.model.js";
import { processBookingNotifications } from "./services/notificationDelivery.service.js";
import { startNotificationWorker } from "./utils/notificationWorker.js";
import NotificationOutbox from "./models/notificationOutbox.model.js";
import BookingLocationAccess from "./models/bookingLocationAccess.model.js";
import Booking from "./models/booking.model.js";
import BookingSlot from "./models/bookingSlot.model.js";
import { verifyReservationIndexes } from "./services/bookingReservation.service.js";
import EmailChangeChallenge from "./models/emailChangeChallenge.model.js";

import app from "./app.js";
import { bookingApiEnabled } from "./utils/bookingApi.js";
import { expireRequestedBookings } from "./services/bookingLifecycle.service.js";
import { startBookingScheduler } from "./utils/bookingScheduler.js";
import { initializeAdminIndexes } from "./services/adminAuth.service.js";
import { validateAdminConfig } from "./utils/adminSecurity.js";
import connectDB from "./config/db.js";
import OtpChallenge from "./models/otpChallenge.model.js";

import { getOtpSecret } from "./utils/otp.js";

const PORT = process.env.PORT || 5000;
const JWT_ACCESS_SECRET = getAccessTokenSecret();

// Avoid printing driver details or relying on arbitrary error fields during cleanup.
function listenerErrorLabel(error) {
  try {
    const code = error?.code;
    if (["EADDRINUSE", "EACCES", "EADDRNOTAVAIL"].includes(code)) return code;
  } catch {
    // Continue shutdown even if the error has a throwing accessor.
  }
  return "Error";
}

const startServer = async () => {
  try {
    if (startup.mode === "staging") {
      const { startStagingHealth } = await import("./config/stagingHealth.js");
      await startStagingHealth(app);
      return;
    }

    // Connect database before starting server
    await connectDB();

    // Wait for user database indexes
    if (process.env.NODE_ENV === "development") {
      getAccessTokenSecret();
      getOtpSecret();

      await User.init();

      console.log("User indexes initialized successfully");

      await AuthSession.init();

      console.log("Session indexes initialized successfully");

      await OtpChallenge.init();

      console.log("OTP indexes initialized successfully");

      await PasswordReset.init();

      console.log("Password reset indexes initialized successfully");
    }

    // Ensure notification preference indexes exist before accepting requests
    await NotificationPreference.createIndexes();

    console.log("Notification preference indexes initialized successfully");

    // Ensure account preference indexes exist before accepting requests
    await AccountPreference.createIndexes();

    console.log("Account preference indexes initialized successfully");

    // Initialize vehicle indexes
    await Vehicle.createIndexes();

    console.log("Vehicle indexes initialized successfully");

    // Initialize host application indexes
    await Host.createIndexes();

    console.log("Host indexes initialized successfully");

    // Initialize charger and geospatial indexes
    await Charger.createIndexes();

    console.log("Charger indexes initialized successfully");

    await Booking.createIndexes();
    await BookingSlot.createIndexes();
    await BookingLocationAccess.createIndexes();
    await NotificationOutbox.createIndexes();
    await Notification.createIndexes();
    await verifyReservationIndexes();

    // Initialize email-change indexes before accepting requests
    await EmailChangeChallenge.createIndexes();
    console.log("Email change indexes initialized successfully");

    if (process.env.NODE_ENV === "development" && process.env.ADMIN_AUTH_ENABLED === "true") {
      validateAdminConfig();
      if (!process.env.ADMIN_ORIGIN) throw new Error("ADMIN_ORIGIN is required");
      await initializeAdminIndexes();
      console.log("Admin authentication indexes initialized successfully");
    }

    const server = app.listen(PORT, () => {
      console.log("WattHood development server running");
    });

    // Controlled test activation only; normal development and production remain disabled.
    const scheduler = bookingApiEnabled(process.env, mongoose.connection.name)
      ? startBookingScheduler({expire: expireRequestedBookings}) : null;

    const notificationWorker = bookingApiEnabled(process.env, mongoose.connection.name)
      ? startNotificationWorker({processBatch: processBookingNotifications}) : null;

    // Handle server startup errors
    server.on("error", async (error) => {
      console.error("Server error:", listenerErrorLabel(error));

      await Promise.all([scheduler?.stop(), notificationWorker?.stop()]);
      await mongoose.disconnect();
      process.exit(1);
    });

    // Gracefully shut down the server
    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      const stopped = Promise.all([scheduler?.stop(), notificationWorker?.stop()]);
      server.close(async () => {
        await stopped;
        await mongoose.disconnect();
        process.exit(0);
      });
    };

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch {
    console.error("Backend startup failed: Error");
    process.exit(1);
  }
};

startServer();
