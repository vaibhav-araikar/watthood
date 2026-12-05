import test from "node:test";

import assert from "node:assert/strict";

import { execFileSync } from "node:child_process";

import { fileURLToPath } from "node:url";

// Resolve backend directory
const backendDirectory = fileURLToPath(new URL("../", import.meta.url));

// Verify backend authentication service exports
test("Backend authentication service exports are valid", async () => {
  const authService = await import("../src/services/auth.service.js");

  assert.equal(typeof authService.registerUser, "function");

  assert.equal(typeof authService.loginUser, "function");
});

// Verify application modules load successfully
test("Backend application loads without module errors", () => {
  assert.doesNotThrow(() => {
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
          await import("./src/app.js");

          console.log("Backend application modules loaded successfully");
        `,
      ],
      {
        cwd: backendDirectory,

        env: {
          ...process.env,

          NODE_ENV: "development",

          MONGODB_DB_NAME: "watthood_dev",

          CORS_ORIGINS: "http://localhost:5173,http://localhost:5174",
        },

        encoding: "utf8",

        timeout: 10000,
      },
    );
  });
});
