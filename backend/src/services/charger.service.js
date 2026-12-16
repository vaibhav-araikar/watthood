import mongoose from "mongoose";
import Booking from "../models/booking.model.js";
import { protectAvailabilityUpdate } from "../utils/bookingAvailabilitySafety.js";
import Charger from "../models/charger.model.js";
import Host from "../models/host.model.js";
import { getChargerReadiness } from "../utils/chargerReadiness.js";

import { EVIDENCE_TYPES } from "../models/chargerEvidence.schema.js";

// Generate consistent charger application errors
const chargerError = (code, message) => {
  const error = new Error(message);
  error.code = code;

  return error;
};

// Retrieve approved host belonging to authenticated account
const getApprovedHost = async (userId) => {
  const host = await Host.findOne({
    userId,
    status: "approved",
  }).lean();

  if (!host) {
    throw chargerError(
      "HOST_NOT_APPROVED",
      "An approved host application is required.",
    );
  }

  return host;
};

// Restrict charger operations to the authenticated host
const getChargerFilter = (hostId, chargerId) => ({
  _id: chargerId,
  hostId,
  archivedAt: null,
});

// Return charger information to its authenticated owner
const formatCharger = (charger) => {
  if (!charger) {
    return null;
  }

  return {
    id: charger._id.toString(),
    name: charger.name,
    description: charger.description,
    chargingType: charger.chargingType,
    connectorTypes: charger.connectorTypes,
    powerKW: charger.powerKW,
    pricePerKWhPaise: charger.pricePerKWhPaise,
    currency: charger.currency,
    address: charger.address,
    location: charger.location ?? null,
    locationSource: charger.locationSource,
    locationConfirmedAt: charger.locationConfirmedAt,
    locationVerified: charger.locationVerified,
    locationVerifiedAt: charger.locationVerifiedAt,
    configuration: charger.configuration ?? null,
    landmark: charger.landmark,
    accessInstructions: charger.accessInstructions,
    confirmsSafeAccess: charger.confirmsSafeAccess,
    acceptInstantBookings: charger.acceptInstantBookings,
    acceptScheduledBookings: charger.acceptScheduledBookings,
    availabilityStatus: charger.availabilityStatus,
    status: charger.status,
    submittedAt: charger.submittedAt,
    reviewedAt: charger.reviewedAt,
    reviewNotes: charger.reviewNotes,
    createdAt: charger.createdAt,
    updatedAt: charger.updatedAt,
  };
};

// Allow only editable charger information
const getEditableFields = (data) => {
  const allowedFields = [
    "name",
    "description",
    "chargingType",
    "connectorTypes",
    "powerKW",
    "pricePerKWhPaise",
    "address",
    "configuration",
    "landmark",
    "accessInstructions",
    "confirmsSafeAccess",
  ];

  const result = {};

  for (const field of allowedFields) {
    if (Object.hasOwn(data, field)) {
      result[field] = data[field];
    }
  }

  return result;
};

// Create a new charger draft
export const createCharger = async (userId, data) => {
  const host = await getApprovedHost(userId);

  const charger = await Charger.create({
    ...getEditableFields(data),
    hostId: host._id,
    status: "draft",
    availabilityStatus: "offline",
    locationVerified: false,
    acceptInstantBookings: false,
    acceptScheduledBookings: false,
  });

  return formatCharger(charger);
};

// Retrieve active chargers belonging to authenticated host
export const getChargers = async (userId) => {
  const host = await getApprovedHost(userId);

  const chargers = await Charger.find({
    hostId: host._id,
    archivedAt: null,
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .lean();

  return chargers.map(formatCharger);
};

// Retrieve individual charger information
export const getCharger = async (userId, chargerId) => {
  const host = await getApprovedHost(userId);

  const charger = await Charger.findOne(
    getChargerFilter(host._id, chargerId),
  ).lean();

  return formatCharger(charger);
};

// Update existing charger draft
export const updateCharger = async (userId, chargerId, data) => {
  const host = await getApprovedHost(userId);

  const updates = getEditableFields(data);

  if (Object.keys(updates).length === 0) {
    throw chargerError("INVALID_CHARGER", "No valid charger updates provided.");
  }

  const filter = getChargerFilter(host._id, chargerId);

  const changes = {
    $set: updates,
  };

  // Reset location confirmation when the address changes
  if (Object.hasOwn(updates, "address")) {
    changes.$set.locationSource = "";
    changes.$set.locationConfirmedAt = null;
    changes.$set.locationVerified = false;
    changes.$set.locationVerifiedAt = null;

    changes.$unset = {
      location: 1,
    };
  }

  // Reset evidence when installation details change
  const evidenceSensitiveFields = [
    "address",
    "chargingType",
    "connectorTypes",
    "powerKW",
    "configuration",
    "confirmsSafeAccess",
  ];

  if (evidenceSensitiveFields.some((field) => Object.hasOwn(updates, field))) {
    changes.$unset = {
      ...changes.$unset,
      verificationEvidence: 1,
    };
  }

  // Only draft chargers can be edited
  const charger = await Charger.findOneAndUpdate(
    {
      ...filter,
      status: "draft",
    },
    changes,
    {
      returnDocument: "after",
      runValidators: true,
    },
  ).lean();

  if (!charger) {
    const existing = await Charger.exists(filter);

    if (!existing) {
      throw chargerError("CHARGER_NOT_FOUND", "Charger not found.");
    }

    throw chargerError(
      "CHARGER_NOT_EDITABLE",
      "Only draft chargers can be edited.",
    );
  }

  return formatCharger(charger);
};

// Archive a charger draft without permanently deleting records
export const archiveCharger = async (userId, chargerId) => {
  const host = await getApprovedHost(userId);

  const filter = getChargerFilter(host._id, chargerId);

  const result = await Charger.updateOne(
    {
      ...filter,
      status: "draft",
    },
    {
      $set: {
        archivedAt: new Date(),
        availabilityStatus: "offline",
        acceptInstantBookings: false,
        acceptScheduledBookings: false,
      },
    },
    {
      runValidators: true,
    },
  );

  if (result.matchedCount !== 1) {
    const existing = await Charger.exists(filter);

    if (!existing) {
      throw chargerError("CHARGER_NOT_FOUND", "Charger not found.");
    }

    throw chargerError(
      "CHARGER_NOT_EDITABLE",
      "Only draft chargers can currently be removed.",
    );
  }

  return true;
};

// Confirm the fixed charger location selected by its owner
export const confirmChargerLocation = async (userId, chargerId, data) => {
  const host = await getApprovedHost(userId);

  const filter = getChargerFilter(host._id, chargerId);

  // Confirm location only for the current charger draft
  const charger = await Charger.findOneAndUpdate(
    {
      ...filter,

      status: "draft",

      updatedAt: new Date(data.expectedUpdatedAt),
    },
    {
      $set: {
        location: {
          type: "Point",

          // GeoJSON requires longitude before latitude
          coordinates: [data.longitude, data.latitude],
        },

        locationSource: "host_pin",

        locationConfirmedAt: new Date(),

        // Host confirmation is not independent verification
        locationVerified: false,

        locationVerifiedAt: null,
      },

      $unset: {
        verificationEvidence: 1,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  ).lean();

  if (!charger) {
    const existing = await Charger.findOne(filter).lean();

    if (!existing) {
      throw chargerError("CHARGER_NOT_FOUND", "Charger not found.");
    }

    if (existing.status !== "draft") {
      throw chargerError(
        "CHARGER_NOT_EDITABLE",
        "Only draft charger locations can be confirmed.",
      );
    }

    throw chargerError(
      "CHARGER_LOCATION_CONFLICT",
      "Charger information has changed. Refresh before confirming its location.",
    );
  }

  return formatCharger(charger);
};

// Retrieve owned charger for lifecycle operations
const getLifecycleCharger = async (userId, chargerId, expectedUpdatedAt) => {
  const host = await getApprovedHost(userId);

  const filter = getChargerFilter(host._id, chargerId);

  const charger = await Charger.findOne(filter)
    .select("+verificationEvidence")
    .lean();

  if (!charger) {
    throw chargerError("CHARGER_NOT_FOUND", "Charger not found.");
  }

  if (charger.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) {
    throw chargerError(
      "CHARGER_REVISION_CONFLICT",
      "Charger information has changed. Refresh and try again.",
    );
  }

  return {
    charger,

    filter: {
      ...filter,
      updatedAt: new Date(expectedUpdatedAt),
    },
  };
};

// Require complete charger submission information
const requireChargerReadiness = (charger) => {
  const readiness = getChargerReadiness(charger);

  if (!readiness.ready) {
    const error = chargerError(
      "CHARGER_NOT_READY",
      "Complete all required charger information before continuing.",
    );

    error.missing = readiness.missing;

    throw error;
  }
};

// Guard required evidence during atomic lifecycle updates
const getEvidenceRequirements = () =>
  Object.fromEntries(
    EVIDENCE_TYPES.map((type) => [
      `verificationEvidence.${type}.image`,
      { $exists: true },
    ]),
  );

// Submit a complete charger application for independent review
export const submitCharger = async (userId, chargerId, data) => {
  const { charger, filter } = await getLifecycleCharger(
    userId,
    chargerId,
    data.expectedUpdatedAt,
  );

  if (charger.status !== "draft") {
    throw chargerError(
      "CHARGER_NOT_EDITABLE",
      "Only draft chargers can be submitted.",
    );
  }

  requireChargerReadiness(charger);

  // Submit without granting verification or availability
  const submitted = await Charger.findOneAndUpdate(
    {
      ...filter,
      ...getEvidenceRequirements(),

      status: "draft",

      locationConfirmedAt: charger.locationConfirmedAt,

      "location.coordinates": charger.location.coordinates,

      confirmsSafeAccess: true,

      "configuration.metering.type": {
        $in: ["integrated", "dedicated_external"],
      },

      "configuration.safety.acceptsElectricalSafetyRequirements": true,

      "configuration.safety.confirmsEquipmentCondition": true,

      "configuration.safety.agreesToProvideEvidence": true,

      "configuration.operatingHours.0": {
        $exists: true,
      },
    },
    {
      $set: {
        status: "pending_review",

        submittedAt: new Date(),

        locationVerified: false,
        locationVerifiedAt: null,

        availabilityStatus: "offline",

        acceptInstantBookings: false,
        acceptScheduledBookings: false,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  ).lean();

  if (!submitted) {
    throw chargerError(
      "CHARGER_REVISION_CONFLICT",
      "Charger information has changed. Refresh and try again.",
    );
  }

  return formatCharger(submitted);
};

// Manage operational availability of approved chargers
export const updateChargerAvailability = async (userId, chargerId, data) => {
  const { charger, filter } = await getLifecycleCharger(
    userId,
    chargerId,
    data.expectedUpdatedAt,
  );

  if (charger.status !== "approved") {
    throw chargerError(
      "CHARGER_NOT_APPROVED",
      "Only approved chargers can manage availability.",
    );
  }

  // Charging sessions will manage occupied chargers
  if (charger.availabilityStatus === "occupied") {
    throw chargerError(
      "CHARGER_OCCUPIED",
      "Availability cannot change during an active charging session.",
    );
  }

  const allowedStatuses = ["offline", "available", "maintenance"];

  if (!allowedStatuses.includes(data.availabilityStatus)) {
    throw chargerError(
      "INVALID_CHARGER",
      "Invalid charger availability status.",
    );
  }

  const activationFilter = {};

  if (data.availabilityStatus === "available") {
    // Require independent location verification
    if (
      charger.locationVerified !== true ||
      !(charger.locationVerifiedAt instanceof Date) ||
      !Number.isFinite(charger.locationVerifiedAt.getTime())
    ) {
      throw chargerError(
        "CHARGER_LOCATION_NOT_VERIFIED",
        "Charger location must be independently verified.",
      );
    }

    requireChargerReadiness(charger);

    Object.assign(activationFilter, getEvidenceRequirements(), {
      locationVerified: true,
      locationVerifiedAt: charger.locationVerifiedAt,
    });
  }

  // Protect charger status and revision during availability changes
  const updated = await mongoose.connection.transaction(async (session) => {
    return protectAvailabilityUpdate({
      update: () => Charger.findOneAndUpdate(
    {
      ...filter,
      ...activationFilter,

      status: "approved",

      availabilityStatus: charger.availabilityStatus,
    },
    {
      $inc: { __v: 1 },
      $set: {
        availabilityStatus: data.availabilityStatus,

        // Booking functionality will be enabled in a later module
        acceptInstantBookings: false,
        acceptScheduledBookings: false,
      },
    },
    {
      session,
      returnDocument: "after",
      runValidators: true,
    },
  ).lean(),

      conflict: () => chargerError(
      "CHARGER_REVISION_CONFLICT",
      "Charger availability has changed. Refresh and try again.",
    ),
      hasReservations: () => Booking.exists({
        chargerId: charger._id,
        status: { $in: ["requested", "confirmed", "in_progress"] },
      }).session(session),
      reservationConflict: () => chargerError(
        "CHARGER_BOOKING_CONFLICT",
        "Resolve active reservations before changing charger availability.",
      ),
    });
  });

  return formatCharger(updated);
};
