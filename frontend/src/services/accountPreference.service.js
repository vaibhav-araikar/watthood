import api from "./api.js";

// Retrieve authenticated user's account preferences
export const getAccountPreferences = async (
  token,
  signal,
) => {
  const response = await api.get(
    "/auth/account-preferences",
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },

      signal,
    },
  );

  return response.data;
};

// Update selected account preferences
export const updateAccountPreferences = async (
  token,
  preferences,
) => {
  const response = await api.patch(
    "/auth/account-preferences",
    preferences,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  return response.data;
};

// Restore default account preferences
export const resetAccountPreferences = async (
  token,
) => {
  const response = await api.post(
    "/auth/account-preferences/reset",
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  return response.data;
};
