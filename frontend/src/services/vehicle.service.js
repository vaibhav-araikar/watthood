import api from "./api.js";

// Retrieve electric vehicles belonging to authenticated user
export const getVehicles = async (token, signal) => {
  const response = await api.get("/vehicles", {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal,
  });

  return response.data;
};

// Retrieve individual vehicle information
export const getVehicle = async (token, vehicleId, signal) => {
  const response = await api.get(`/vehicles/${vehicleId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal,
  });

  return response.data;
};

// Register a new electric vehicle
export const createVehicle = async (token, vehicleData) => {
  const response = await api.post("/vehicles", vehicleData, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return response.data;
};

// Update an existing electric vehicle
export const updateVehicle = async (token, vehicleId, vehicleData) => {
  const response = await api.patch(`/vehicles/${vehicleId}`, vehicleData, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return response.data;
};

// Archive an existing electric vehicle
export const archiveVehicle = async (token, vehicleId) => {
  const response = await api.delete(`/vehicles/${vehicleId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  return response.data;
};

// Select preferred electric vehicle
export const setDefaultVehicle = async (token, vehicleId) => {
  const response = await api.patch(
    `/vehicles/${vehicleId}/default`,
    {},
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  return response.data;
};

// Extract vehicle API error message
export const getVehicleError = (error) => {
  return (
    error.response?.data?.errors?.[0]?.message ||
    error.response?.data?.message ||
    "Unable to complete vehicle request. Please try again."
  );
};
