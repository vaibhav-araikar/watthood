import "dotenv/config";
import mongoose from "mongoose";

import app from "./app.js";
import connectDB from "./config/db.js";

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Connect database before starting server
    await connectDB();

    const server = app.listen(PORT, () => {
      console.log(`WattHood server running on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV}`);
      console.log(`API: http://localhost:${PORT}/api/v1`);
    });

    // Handle server startup errors
    server.on("error", async (error) => {
      console.error("Server error:", error.code || error.name);

      await mongoose.disconnect();
      process.exit(1);
    });

    // Gracefully shut down the server
    const shutdown = () => {
      server.close(async () => {
        await mongoose.disconnect();
        process.exit(0);
      });
    };

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    console.error("Backend startup failed:", error.name);
    process.exit(1);
  }
};

startServer();
