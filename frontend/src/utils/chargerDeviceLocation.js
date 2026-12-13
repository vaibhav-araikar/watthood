// Assess coordinates captured from the device, not from Google map content.
export const assessDeviceLocation = (coords) => {
  if (!coords || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude) ||
      Math.abs(coords.latitude) > 90 || Math.abs(coords.longitude) > 180) return null;
  const accuracy = Number.isFinite(coords.accuracy) && coords.accuracy >= 0 ? coords.accuracy : null;
  return {
    coordinates: { longitude: coords.longitude.toFixed(6), latitude: coords.latitude.toFixed(6) },
    accuracy,
    warning: accuracy === null || accuracy > 100
      ? "GPS accuracy is lower than recommended or unavailable. Confirm only if these coordinates represent the fixed charger installation. Independent admin verification is required."
      : "",
  };
};
