// Generate WattHood verification email
export const createOtpEmail = (otp) => {
  if (!/^\d{6}$/.test(otp)) {
    throw new Error("Invalid OTP format");
  }

  return {
    subject: "Verify your WattHood account",

    text: `
Your WattHood verification code is ${otp}.

This code expires in 5 minutes.

Do not share this code with anyone.

Power Together. Drive Further.
    `.trim(),

    html: `
      <div style="
        background:#080D0B;
        padding:32px 16px;
        font-family:Arial,sans-serif;
        color:#FFFFFF;
      ">

        <div style="
          max-width:460px;
          margin:0 auto;
          background:#14221B;
          border:1px solid #2B4034;
          border-radius:20px;
          padding:32px;
          text-align:center;
        ">

          <h1 style="
            color:#38E88A;
            font-size:28px;
            margin:0;
          ">
            WattHood
          </h1>

          <p style="
            color:#A0B3A8;
            font-size:13px;
          ">
            Power Together. Drive Further.
          </p>

          <hr style="
            border:0;
            border-top:1px solid #2B4034;
            margin:24px 0;
          ">

          <h2 style="color:#FFFFFF;">
            Verify your email
          </h2>

          <p style="
            color:#A0B3A8;
            line-height:1.7;
          ">
            Enter the verification code below
            to verify your WattHood account.
          </p>

          <div style="
            background:#203229;
            border:1px solid #2B4034;
            border-radius:14px;
            padding:20px 8px;
            margin:24px 0;
            color:#38E88A;
            font-size:32px;
            font-weight:bold;
            letter-spacing:8px;
          ">
            ${otp}
          </div>

          <p style="color:#A0B3A8;">
            This code expires in 5 minutes.
          </p>

          <p style="
            color:#A0B3A8;
            font-size:12px;
            line-height:1.7;
          ">
            Never share this code with anyone.
            If you did not request this code,
            you can ignore this email.
          </p>

          <hr style="
            border:0;
            border-top:1px solid #2B4034;
            margin:24px 0;
          ">

          <p style="
            color:#A0B3A8;
            font-size:11px;
          ">
            © ${new Date().getFullYear()} WattHood.
            All rights reserved.
          </p>

        </div>

      </div>
    `,
  };
};
