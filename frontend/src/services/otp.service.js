import api from "./api.js";

// Request a code for the authenticated account's registered destination
export const requestOtp = async (channel, accessToken) => {
  const response = await api.post("/auth/otp/request", { channel }, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return response.data;
};

// Verify the code against its specific challenge
export const verifyOtp = async (channel, challengeId, otp, accessToken) => {
  const response = await api.post("/auth/otp/verify", { channel, challengeId, otp }, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return response.data;
};
