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
export const refreshUser = async () => {
  const response = await api.post("/auth/refresh");

  return response.data;
};

// Logout current browser
export const logoutUser = async () => {
  const response = await api.post("/auth/logout");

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
