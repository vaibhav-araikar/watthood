// Create password reset email template
export const createPasswordResetEmail = (token) => {
  // Validate password reset token
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid password reset token");
  }

  const frontendUrl = process.env.PASSWORD_RESET_FRONTEND_URL;

  if (!frontendUrl) {
    throw new Error("Password reset frontend URL is not configured");
  }

  // Create secure password reset link
  const resetUrl = new URL(frontendUrl);

  // Restrict password reset links to configured local frontend
  if (
    resetUrl.origin !== "http://localhost:5173" ||
    resetUrl.pathname !== "/reset-password" ||
    resetUrl.username ||
    resetUrl.password ||
    resetUrl.search ||
    resetUrl.hash
  ) {
    throw new Error("Invalid password reset frontend URL");
  }

  // Keep reset token out of normal HTTP request URLs
  resetUrl.hash = `token=${token}`;

  const resetLink = resetUrl.toString();

  const subject = "Reset your WattHood password";

  const text = `
WattHood - Password Reset

We received a request to reset your WattHood account password.

Reset your password using the following link:

${resetLink}

This link expires in 15 minutes and can only be used once.

If you did not request a password reset, please ignore this email.

Power Together. Drive Further.
  `.trim();

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your WattHood password</title>
</head>

<body style="margin:0;padding:24px;background:#080D0B;font-family:Arial,sans-serif;color:#FFFFFF;">

  <div style="max-width:520px;margin:auto;background:#14221B;border:1px solid #2B4034;border-radius:18px;padding:32px;">

    <h1 style="color:#38E88A;font-size:28px;margin-top:0;">
      WattHood
    </h1>

    <hr style="border:0;border-top:1px solid #2B4034;">

    <h2 style="font-size:23px;color:#FFFFFF;">
      Reset your password
    </h2>

    <p style="color:#A0B3A8;font-size:15px;line-height:1.7;">
      We received a request to reset your WattHood account password.
      Click the button below to create a new password.
    </p>

    <div style="text-align:center;margin:30px 0;">
      <a
        href="${resetLink}"
        style="display:inline-block;background:#38E88A;color:#080D0B;padding:15px 28px;border-radius:10px;text-decoration:none;font-size:15px;font-weight:bold;"
      >
        Reset Password
      </a>
    </div>

    <div style="background:#203229;border-radius:10px;padding:16px;">

      <p style="color:#92F5BC;font-size:14px;margin:0;">
        This password reset link expires in 15 minutes
        and can only be used once.
      </p>

    </div>

    <p style="color:#A0B3A8;font-size:13px;line-height:1.7;">
      If you did not request a password reset, you can safely
      ignore this email. Your password will remain unchanged.
    </p>

    <hr style="border:0;border-top:1px solid #2B4034;">

    <p style="text-align:center;color:#38E88A;font-size:13px;">
      Power Together. Drive Further.
    </p>

    <p style="text-align:center;color:#A0B3A8;font-size:11px;">
      WattHood | Automated security email
    </p>

  </div>

</body>
</html>
  `;

  return {
    subject,
    text,
    html,
  };
};
