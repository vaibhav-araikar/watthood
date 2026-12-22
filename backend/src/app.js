import adminOperationsRoutes from "./routes/adminOperations.routes.js";
import express from "express";
import adminAuthRoutes from "./routes/adminAuth.routes.js";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import mongoose from "mongoose";
import { HEALTH_ROUTE } from "@watthood/shared";
import authRoutes from "./routes/auth.routes.js";
import vehicleRoutes from "./routes/vehicle.routes.js";
import hostRoutes from "./routes/host.routes.js";
import chargerRoutes from "./routes/charger.routes.js";
import bookingRoutes from "./routes/booking.routes.js";
import chargingRoutes from "./routes/charging.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import discoveryRoutes from "./routes/discovery.routes.js";
import cookieParser from "cookie-parser";

import { notFound, errorHandler } from "./middleware/error.middleware.js";

const app = express();

// Allowed frontend and admin origins
const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Security middleware
// Parse incoming cookies
app.use(cookieParser());
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);

// Parse incoming request data
app.use(express.json({ limit: "1mb" }));
app.use(
  express.urlencoded({
    extended: true,
    limit: "1mb",
  }),
);

// Request logging without query strings
// Only the known health route is safe to print. Other paths may contain identifiers.
morgan.token("safe-path", (req) => (req.path === HEALTH_ROUTE ? HEALTH_ROUTE : "[redacted]"));

app.use(morgan(":method :safe-path :status :response-time ms"));

// Health check API
app.get(HEALTH_ROUTE, (req, res) => {
  const isConnected = mongoose.connection.readyState === 1;

  res.status(isConnected ? 200 : 503).json({
    success: isConnected,
    message: isConnected
      ? "WattHood backend is running"
      : "Database is unavailable",
    database: isConnected ? "connected" : "disconnected",
    timestamp: new Date().toISOString(),
  });
});

// Authentication routes (development only)
if (process.env.NODE_ENV === "development") {
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/vehicles", vehicleRoutes);
  app.use("/api/v1/hosts", hostRoutes);
  app.use("/api/v1/chargers", chargerRoutes);
  app.use("/api/v1/discovery", discoveryRoutes);
  app.use("/api/v1/bookings", bookingRoutes);
  app.use("/api/v1", (req, res, next) => { if (/^\/charging-sessions(?:\/|$)|^\/bookings\/[^/]+\/check-in$/.test(req.path)) return chargingRoutes(req,res,next); next(); });
  app.use("/api/v1/notifications", notificationRoutes);
}

// Error handling middleware
// Dedicated administrator authentication routes (disabled unless explicitly enabled)
app.use("/api/v1/admin/auth", adminAuthRoutes);
app.use("/api/v1/admin/operations", adminOperationsRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
