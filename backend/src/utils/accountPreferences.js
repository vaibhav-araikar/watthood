// Supported reduced motion preferences
export const SUPPORTED_REDUCED_MOTION = Object.freeze([
  "system",
  "reduce",
]);

// Supported account time zones
export const SUPPORTED_TIME_ZONES = Object.freeze([
  "Asia/Kolkata",
  "UTC",
]);

// Supported distance display units
export const SUPPORTED_DISTANCE_UNITS = Object.freeze([
  "km",
  "mi",
]);

// Supported charging search radius values in kilometres
export const SUPPORTED_SEARCH_RADIUS_KM = Object.freeze([
  5,
  10,
  20,
  30,
  50,
]);

// Default appearance preferences
export const DEFAULT_APPEARANCE_PREFERENCES = Object.freeze({
  reducedMotion: "system",
});

// Default regional preferences
export const DEFAULT_REGIONAL_PREFERENCES = Object.freeze({
  timeZone: "Asia/Kolkata",
});

// Default charging preferences
export const DEFAULT_CHARGING_PREFERENCES = Object.freeze({
  distanceUnit: "km",
  searchRadiusKm: 10,
});

// Return independent default account preferences
export const createDefaultAccountPreferences = () => {
  return {
    appearance: {
      ...DEFAULT_APPEARANCE_PREFERENCES,
    },

    regional: {
      ...DEFAULT_REGIONAL_PREFERENCES,
    },

    charging: {
      ...DEFAULT_CHARGING_PREFERENCES,
    },
  };
};
