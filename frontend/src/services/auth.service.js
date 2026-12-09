import api from "./api.js";

// Register a new user
export const registerUser = async (userData) => {
  const response = await api.post("/auth/register", userData);

  return response.data;
};

// Login existing user
export const loginUser = async (credentials) => {
  const response = await api.post("/auth/login", credentials);

  return response.data;
};

// Restore or refresh authentication session
export const refreshUser = async (expectedSessionId) => {
  const body =
    expectedSessionId === undefined ? undefined : { expectedSessionId };

  const response = await api.post("/auth/refresh", body);

  return response.data;
};

// Logout current browser session
export const logoutUser = async (expectedSessionId) => {
  const response = await api.post("/auth/logout", {
    expectedSessionId,
  });

  return response.data;
};

// Request password reset email
export const forgotPassword = async (email) => {
  const response = await api.post("/auth/forgot-password", {
    email,
  });

  return response.data;
};

// Reset account password
export const resetPassword = async (token, newPassword, confirmPassword) => {
  const response = await api.post("/auth/reset-password", {
    token,
    newPassword,
    confirmPassword,
  });

  return response.data;
};

// Get authenticated user profile
export const getUserProfile = async (accessToken) => {
  const response = await api.get("/auth/me", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return response.data;
};

// Get current user permissions
export const getUserPermissions = async (accessToken) => {
  const response = await api.get("/auth/permissions", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return response.data;
};

// Get a safe authentication error message
export const getAuthError = (error) => {
  const response = error.response?.data;

  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    return response.errors
      .map((item) => `${item.field}: ${item.message}`)
      .join(" | ");
  }

  return (
    response?.message ||
    error.message ||
    "Something went wrong. Please try again."
  );
};
