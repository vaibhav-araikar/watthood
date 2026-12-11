import api from "./api.js";

// Retrieve authenticated user's host application
export const getHostApplication = async (token, signal) => {
  const response = await api.get("/hosts/me", {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal,
  });

  return response.data;
};

// Create a host application draft
export const createHostApplication = async (token, data) => {
  const response = await api.post("/hosts", data, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return response.data;
};

// Update existing host application draft
export const updateHostApplication = async (token, data) => {
  const response = await api.patch("/hosts/me", data, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return response.data;
};

// Submit host application for verification
export const submitHostApplication = async (token) => {
  const response = await api.post(
    "/hosts/me/submit",
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  return response.data;
};

// Request a new host activation code for the authenticated account
export const requestHostOtp = async (token, signal) => {
  const response = await api.post("/hosts/me/otp/request", {}, {
    headers: { Authorization: `Bearer ${token}` }, signal,
  });
  return response.data;
};

// Verify host activation using the current authenticated account
export const verifyHostOtp = async (token, data, signal) => {
  const response = await api.post("/hosts/me/otp/verify", data, {
    headers: { Authorization: `Bearer ${token}` }, signal,
  });
  return response.data;
};

// Return readable host application errors
export const getHostError = (error) => {
  return (
    error.response?.data?.errors?.[0]?.message ||
    error.response?.data?.message ||
    "Unable to complete host request. Please try again."
  );
};
