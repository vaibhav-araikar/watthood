// Validate the health response before displaying it in the frontend.
export const isHealthResponse = (data) => {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        return false;
    }

    return typeof data.success === "boolean" &&
        typeof data.message === "string" &&
        data.database === (data.success ? "connected" : "disconnected") &&
        typeof data.timestamp === "string" &&
        Number.isFinite(Date.parse(data.timestamp));
};
