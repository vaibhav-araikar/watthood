// Send transactional email using Resend
export const sendEmail = async ({ to, subject, html, text }) => {
  const apiKey = process.env.RESEND_API_KEY;

  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    throw new Error("Email service is not configured");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",

    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      from,
      to: [to],
      subject,
      html,
      text,
    }),

    signal: AbortSignal.timeout(10000),
  });

  const result = await response.json();

  // Check email delivery request status
  if (!response.ok || !result.id) {
    throw new Error(`Email provider rejected request (${response.status})`);
  }

  return {
    success: true,
    messageId: result.id,
  };
};
