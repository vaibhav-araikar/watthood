import api from "./api";

// Check backend and database status
export const getBackendHealth = async () => {
  const response = await api.get("/health");

  return response.data;
};
