import nodemailer from "nodemailer";

// Send email using Gmail SMTP
export const sendGmailEmail = async ({ to, subject, html, text }) => {
  // Restrict Gmail delivery to development
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.MONGODB_DB_NAME !== "watthood_dev"
  ) {
    throw new Error("Development Gmail delivery is unavailable");
  }

  const gmailUser = process.env.GMAIL_USER?.trim();

  const appPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");

  // Validate Gmail configuration
  if (!gmailUser || !appPassword) {
    throw new Error("Gmail service is not configured");
  }

  const recipient = to?.trim().toLowerCase();

  // Validate a single recipient email address
  if (
    !recipient ||
    recipient.length > 254 ||
    !/^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(recipient)
  ) {
    throw new Error("Invalid recipient email address");
  }

  // Create secure Gmail SMTP transporter
  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",

    port: 465,

    secure: true,

    auth: {
      user: gmailUser,
      pass: appPassword,
    },

    connectionTimeout: 10000,

    greetingTimeout: 10000,

    socketTimeout: 15000,
  });

  // Send email
  const result = await transporter.sendMail({
    from: {
      name: "WattHood",
      address: gmailUser,
    },

    to: {
      address: recipient,
    },

    subject,

    html,

    text,
  });

  // Check whether email was accepted
  if (!result.accepted?.length || result.rejected?.length) {
    throw new Error("Gmail rejected the email request");
  }

  return {
    success: true,
    messageId: result.messageId,
  };
};
