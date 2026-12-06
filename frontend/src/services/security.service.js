import api from "./api.js";

// Change authenticated account password
export const changeAccountPassword = async (
  accessToken,
  passwordData,
) => {
  const response = await api.post(
    "/auth/change-password",
    passwordData,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  return response.data;
};
