import api from "./api";

import { HEALTH_PATH, isHealthResponse } from "@watthood/shared";

// Check backend and database status
export const getBackendHealth = async () => {
  const response = await api.get(HEALTH_PATH);

  // Validate backend response
  if (!isHealthResponse(response.data)) {
    throw new Error("Invalid backend health response");
  }

  return response.data;
};
