import api from "./api.js";

// Request a code for the authenticated account's registered destination
export const requestOtp = async (channel, accessToken) => {
  // Allow only email OTP
  if (channel !== "email") {
    throw new Error("Only email verification is supported");
  }

  const response = await api.post(
    "/auth/otp/request",
    {
      channel: "email",
    },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  return response.data;
};

// Verify the code against its specific challenge
export const verifyOtp = async (channel, challengeId, otp, accessToken) => {
  // Allow only email OTP
  if (channel !== "email") {
    throw new Error("Only email verification is supported");
  }

  const response = await api.post(
    "/auth/otp/verify",
    {
      channel: "email",
      challengeId,
      otp,
    },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  return response.data;
};
