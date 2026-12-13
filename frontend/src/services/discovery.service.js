import api from "./api.js";
const read = async (path, token, signal, params) => {
  const response = await api.get(path, { headers: { Authorization: `Bearer ${token}` }, signal, params });
  if (response.data?.success !== true || !response.data.data) throw new Error("Unexpected discovery response.");
  return response.data.data;
};
export const discoveryApi = {
  async nearby(token, params, signal) {
    const data = await read("/discovery/nearby", token, signal, params);
    if (!Array.isArray(data.chargers)) throw new Error("Invalid charger results.");
    return data.chargers;
  },
  async details(token, id, signal) {
    const data = await read(`/discovery/chargers/${encodeURIComponent(id)}`, token, signal);
    if (!data.charger) throw new Error("Charger unavailable.");
    return data.charger;
  },
};
