// Send email using Resend API
export const sendEmail = async ({ to, subject, html, text }) => {
  const apiKey = process.env.RESEND_API_KEY;

  const from = process.env.EMAIL_FROM;

  // Validate email configuration
  if (!apiKey || !from) {
    throw new Error("Resend email service is not configured");
  }

  // Send email through Resend API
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

  // Validate email provider response
  if (!response.ok || !result.id) {
    throw new Error(
      `Resend email provider rejected request (${response.status})`,
    );
  }

  return {
    success: true,
    messageId: result.id,
  };
};
