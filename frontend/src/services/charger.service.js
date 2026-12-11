import api from "./api.js";

// Create authenticated request configuration
const getConfig = (token, signal, extraHeaders = {}) => ({
  headers: {
    Authorization: `Bearer ${token}`,
    ...extraHeaders,
  },
  signal,
});

// Validate successful charger API responses
const readResponse = (response) => {
  if (response.data?.success !== true) {
    throw new Error("Unexpected charger API response.");
  }

  return response.data.data ?? null;
};

const chargerPath = (id) => `/chargers/${encodeURIComponent(id)}`;

// Define supported charger API operations
export const chargerApi = {
  // Retrieve all owned chargers
  async list(token, args, signal) {
    const response = await api.get("/chargers", getConfig(token, signal));

    return readResponse(response).chargers;
  },

  // Retrieve individual charger
  async get(token, [id], signal) {
    const response = await api.get(chargerPath(id), getConfig(token, signal));

    return readResponse(response).charger;
  },

  // Register new charger draft
  async create(token, [data], signal) {
    const response = await api.post(
      "/chargers",
      data,
      getConfig(token, signal),
    );

    return readResponse(response).charger;
  },

  // Update existing charger draft
  async update(token, [id, data], signal) {
    const response = await api.patch(
      chargerPath(id),
      data,
      getConfig(token, signal),
    );

    return readResponse(response).charger;
  },

  // Archive charger draft
  async remove(token, [id], signal) {
    const response = await api.delete(
      chargerPath(id),
      getConfig(token, signal),
    );

    readResponse(response);

    return true;
  },

  // Confirm independently sourced fixed coordinates
  async confirmLocation(token, [id, data], signal) {
    const response = await api.post(
      `${chargerPath(id)}/confirm-location`,
      data,
      getConfig(token, signal),
    );

    return readResponse(response).charger;
  },

  // Retrieve verification evidence metadata
  async listEvidence(token, [id], signal) {
    const response = await api.get(
      `${chargerPath(id)}/evidence`,
      getConfig(token, signal),
    );

    return readResponse(response);
  },

  // Retrieve private verification photograph
  async getEvidence(token, [id, type], signal) {
    const response = await api.get(
      `${chargerPath(id)}/evidence/${encodeURIComponent(type)}`,
      {
        ...getConfig(token, signal),
        responseType: "blob",
      },
    );

    return response.data;
  },

  // Upload or replace verification photograph
  async uploadEvidence(token, [id, type, file, updatedAt], signal) {
    const formData = new FormData();

    formData.append("image", file);

    const response = await api.put(
      `${chargerPath(id)}/evidence/${encodeURIComponent(type)}`,
      formData,
      {
        ...getConfig(token, signal, {
          "Content-Type": undefined,
          "X-Charger-Updated-At": updatedAt,
        }),
        timeout: 30000,
      },
    );

    return readResponse(response);
  },

  // Remove verification photograph
  async removeEvidence(token, [id, type, updatedAt], signal) {
    const response = await api.delete(
      `${chargerPath(id)}/evidence/${encodeURIComponent(type)}`,
      getConfig(token, signal, {
        "X-Charger-Updated-At": updatedAt,
      }),
    );

    return readResponse(response);
  },

  // Submit completed charger application
  async submit(token, [id, updatedAt], signal) {
    const response = await api.post(
      `${chargerPath(id)}/submit`,
      {
        expectedUpdatedAt: updatedAt,
      },
      getConfig(token, signal),
    );

    return readResponse(response).charger;
  },

  // Change approved charger availability
  async updateAvailability(token, [id, availabilityStatus, updatedAt], signal) {
    const response = await api.patch(
      `${chargerPath(id)}/availability`,
      {
        availabilityStatus,
        expectedUpdatedAt: updatedAt,
      },
      getConfig(token, signal),
    );

    return readResponse(response).charger;
  },
};

// Return readable charger operation errors
export const getChargerError = async (error) => {
  let data = error.response?.data;

  if (data instanceof Blob) {
    try {
      data = JSON.parse(await data.text());
    } catch {
      data = null;
    }
  }

  if (Array.isArray(data?.missing)) {
    return data.missing.join(". ");
  }

  if (Array.isArray(data?.errors) && data.errors.length) {
    return data.errors.map((item) => item.message).join(" | ");
  }

  return (
    data?.message || error.message || "Unable to complete charger operation."
  );
};
