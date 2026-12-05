import "dotenv/config";

import { sendGmailEmail } from "../src/services/gmail.service.js";

import { createOtpEmail } from "../src/templates/otpEmail.template.js";

import { generateOtp } from "../src/utils/otp.js";

// Test Gmail OTP email delivery
const testGmail = async () => {
  try {
    if (process.env.NODE_ENV !== "development") {
      throw new Error("Gmail testing is allowed only in development");
    }

    const recipient = process.env.GMAIL_TEST_TO?.trim();

    if (!recipient) {
      throw new Error("Gmail test recipient is not configured");
    }

    // Generate secure six-digit OTP
    const otp = generateOtp();

    // Reuse existing WattHood OTP email template
    const email = createOtpEmail(otp);

    // Send test email
    const result = await sendGmailEmail({
      to: recipient,

      ...email,

      subject: "[Development Test] WattHood Email Verification",
    });

    console.log("Gmail OTP email request successful");

    console.log("Message ID:", result.messageId);
  } catch (error) {
    console.error("Gmail test failed");

    console.error("Error code:", error.code || error.name);

    process.exitCode = 1;
  }
};

await testGmail();
