export const SUPPORTED_ACCOUNT_PREFERENCES = Object.freeze({
  appearance: Object.freeze({
    reducedMotion: Object.freeze([
      "system",
      "reduce",
    ]),
  }),

  regional: Object.freeze({
    timeZone: Object.freeze([
      "Asia/Kolkata",
      "UTC",
    ]),
  }),

  charging: Object.freeze({
    distanceUnit: Object.freeze([
      "km",
      "mi",
    ]),

    searchRadiusKm: Object.freeze([
      5,
      10,
      20,
      30,
      50,
    ]),
  }),
});

// Validate account preferences returned by the backend
export const readAccountPreferences = (
  response,
) => {
  const preferences =
    response?.data?.preferences;

  if (
    response?.success !== true ||
    !preferences
  ) {
    throw new Error(
      "Invalid account preference response",
    );
  }

  const result = {};

  for (const group of Object.keys(
    SUPPORTED_ACCOUNT_PREFERENCES,
  )) {
    result[group] = {};

    const supported =
      SUPPORTED_ACCOUNT_PREFERENCES[group];

    for (const key of Object.keys(supported)) {
      const value =
        preferences[group]?.[key];

      if (!supported[key].includes(value)) {
        throw new Error(
          "Invalid account preference response",
        );
      }

      result[group][key] = value;
    }
  }

  return {
    ...result,

    updatedAt:
      preferences.updatedAt ?? null,
  };
};

// Convert kilometres into the selected display unit
export const formatDistance = (
  distanceKm,
  unit = "km",
) => {
  if (
    typeof distanceKm !== "number" ||
    !Number.isFinite(distanceKm) ||
    distanceKm < 0
  ) {
    return "—";
  }

  if (unit === "mi") {
    return `${(distanceKm / 1.609344).toFixed(1)} mi`;
  }

  return `${Number(distanceKm.toFixed(1))} km`;
};

// Format date and time using the selected account time zone
export const formatAccountDateTime = (
  value,
  timeZone = "Asia/Kolkata",
  options = {
    dateStyle: "medium",
    timeStyle: "short",
  },
) => {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  const supportedTimeZone =
    SUPPORTED_ACCOUNT_PREFERENCES.regional.timeZone
      .includes(timeZone)
      ? timeZone
      : "Asia/Kolkata";

  return new Intl.DateTimeFormat(
    "en-IN",
    {
      ...options,

      timeZone: supportedTimeZone,
    },
  ).format(date);
};
