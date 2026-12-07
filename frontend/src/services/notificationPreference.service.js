import api from "./api.js";

// Retrieve authenticated account notification preferences
export const getNotificationPreferences = async (
  token,
  signal,
) => {
  const response = await api.get(
    "/auth/notification-preferences",
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },

      signal,
    },
  );

  return response.data;
};

// Save selected notification preferences
export const updateNotificationPreferences = async (
  token,
  preferences,
) => {
  const response = await api.patch(
    "/auth/notification-preferences",
    preferences,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  return response.data;
};

// Restore default notification preferences
export const resetNotificationPreferences = async (
  token,
) => {
  const response = await api.post(
    "/auth/notification-preferences/reset",
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  return response.data;
};
