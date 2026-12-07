import api from "./api.js";

// Retrieve active authentication sessions
export const getDeviceSessions = async (
  accessToken,
  signal,
) => {
  const response = await api.get("/auth/sessions", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal,
  });

  return response.data;
};

// Revoke an individual authentication session
export const revokeDeviceSession = async (
  accessToken,
  sessionId,
) => {
  const response = await api.delete(
    `/auth/sessions/${encodeURIComponent(sessionId)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  return response.data;
};

// Revoke all other authentication sessions
export const logoutOtherDeviceSessions = async (
  accessToken,
) => {
  const response = await api.post(
    "/auth/logout-others",
    {},
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  return response.data;
};
