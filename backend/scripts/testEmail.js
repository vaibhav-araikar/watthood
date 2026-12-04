import "dotenv/config";

import { sendEmail } from "../src/services/email.service.js";

import { createOtpEmail } from "../src/templates/otpEmail.template.js";

import { generateOtp } from "../src/utils/otp.js";

// Test real email delivery
const testEmail = async () => {
  try {
    if (process.env.NODE_ENV !== "development") {
      throw new Error("Email test is allowed only in development");
    }

    const to = process.env.EMAIL_TEST_TO;

    if (!to) {
      throw new Error("EMAIL_TEST_TO is not configured");
    }

    const otp = generateOtp();

    const email = createOtpEmail(otp);

    const result = await sendEmail({
      to,
      ...email,
      subject: "[Development Test] WattHood verification",
    });

    console.log("Email request successful");

    console.log("Message ID:", result.messageId);
  } catch (error) {
    console.error("Email test failed:", error.message);

    process.exitCode = 1;
  }
};

await testEmail();
