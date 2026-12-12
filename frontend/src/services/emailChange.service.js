import api from "./api.js";

// Use the existing authenticated Axios client and cookie policy
const config = (token, signal) => ({
  headers: { Authorization: `Bearer ${token}` },
  signal,
  timeout: 90000,
});

export const requestEmailChangeApi = async (token, data, signal) => {
  const response = await api.post("/auth/email-change/request", data, config(token, signal));
  return response.data;
};

export const verifyEmailChangeApi = async (token, data) => {
  const response = await api.post("/auth/email-change/verify", data, config(token));
  return response.data;
};
