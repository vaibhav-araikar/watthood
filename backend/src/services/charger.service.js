import Charger from "../models/charger.model.js";
import Host from "../models/host.model.js";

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
