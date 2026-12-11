import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { sendOtp } from "../src/controllers/otp.controller.js";
import { isDisposableEmail } from "../src/utils/emailPolicy.js";

const response = () => ({
  statusCode: 200, body: null,
  set() { return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

// Do not create an OTP challenge or contact a provider for known temporary mail
test("Reject disposable account OTP before database transaction", async (t) => {
  const variables = {
    NODE_ENV: "development", MONGODB_DB_NAME: "watthood_dev",
    OTP_EMAIL_DELIVERY_MODE: "gmail_dev", GMAIL_USER: "fixture@example.net",
    GMAIL_APP_PASSWORD: "not-a-real-credential", OTP_DELIVERY_MODE: "disabled",
  };
  const old = Object.fromEntries(Object.keys(variables).map((key) => [key, process.env[key]]));
  Object.assign(process.env, variables);
  t.after(() => {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  t.mock.method(mongoose.connection, "transaction", async () => assert.fail("No challenge should be created"));
  const email = "fixture@mailinator.com";
  assert.equal(isDisposableEmail(email), true);
  const res = response();
  await sendOtp({ body: { channel: "email" }, user: { email }, auth: { userId: "507f1f77bcf86cd799439011" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "DISPOSABLE_EMAIL");
  assert.equal(mongoose.connection.transaction.mock.callCount(), 0);
});
