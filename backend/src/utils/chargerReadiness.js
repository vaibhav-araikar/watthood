import { chargerConfigurationSchema } from "../validators/chargerConfiguration.validator.js";

import { EVIDENCE_TYPES } from "../models/chargerEvidence.schema.js";

// Validate stored charger installation coordinates
const hasConfirmedLocation = (charger) => {
  const coordinates = charger.location?.coordinates;

  return (
    charger.location?.type === "Point" &&
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    coordinates.every(Number.isFinite) &&
    coordinates[0] >= -180 &&
    coordinates[0] <= 180 &&
    coordinates[1] >= -90 &&
    coordinates[1] <= 90 &&
    Boolean(charger.locationSource) &&
    charger.locationConfirmedAt instanceof Date &&
    Number.isFinite(charger.locationConfirmedAt.getTime())
  );
};

// Determine whether a charger is ready for verification
export const getChargerReadiness = (charger) => {
  const missing = [];

  if (!hasConfirmedLocation(charger)) {
    missing.push("Confirm the fixed charger location");
  }

  if (charger.confirmsSafeAccess !== true) {
    missing.push("Confirm safe vehicle access");
  }

  const configuration = chargerConfigurationSchema.safeParse(
    charger.configuration,
  );

  if (!configuration.success) {
    missing.push("Complete the charger configuration");
  } else {
    const data = configuration.data;

    if (data.metering.type === "not_configured") {
      missing.push("Configure an energy meter");
    }

    if (!Object.values(data.safety).every((value) => value === true)) {
      missing.push("Accept all safety declarations");
    }

    if (data.operatingHours.length === 0) {
      missing.push("Configure weekly operating hours");
    }
  }

  // Verify that every required evidence category exists
  for (const type of EVIDENCE_TYPES) {
    const photo = charger.verificationEvidence?.[type];

    if (
      !photo?.image ||
      photo.contentType !== "image/webp" ||
      !(photo.uploadedAt instanceof Date) ||
      !Number.isFinite(photo.uploadedAt.getTime())
    ) {
      missing.push(`Upload ${type.replaceAll("_", " ")} evidence`);
    }
  }

  return {
    ready: missing.length === 0,
    missing,
  };
};
