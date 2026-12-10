import Host from "../models/host.model.js";
import Charger from "../models/charger.model.js";

import { EVIDENCE_TYPES } from "../models/chargerEvidence.schema.js";

// Generate consistent evidence operation errors
const evidenceError = (code, message) => {
  const error = new Error(message);
  error.code = code;

  return error;
};

// Restrict evidence operations to approved charger owners
const getOwnedFilter = async (userId, chargerId) => {
  const host = await Host.findOne({
    userId,
    status: "approved",
  }).lean();

  if (!host) {
    throw evidenceError(
      "HOST_NOT_APPROVED",
      "An approved host application is required.",
    );
  }

  return {
    _id: chargerId,
    hostId: host._id,
    archivedAt: null,
  };
};

// Validate supported evidence categories
const getEvidencePath = (type) => {
  if (!EVIDENCE_TYPES.includes(type)) {
    throw evidenceError(
      "INVALID_EVIDENCE_TYPE",
      "Invalid charger evidence category.",
    );
  }

  return `verificationEvidence.${type}`;
};

// Retrieve private evidence for the authenticated owner
const getOwnedCharger = async (userId, chargerId) => {
  const filter = await getOwnedFilter(userId, chargerId);

  const charger = await Charger.findOne(filter).select("+verificationEvidence");

  if (!charger) {
    throw evidenceError("CHARGER_NOT_FOUND", "Charger not found.");
  }

  return charger;
};

// Return evidence metadata without exposing image bytes
export const listChargerEvidence = async (userId, chargerId) => {
  const charger = await getOwnedCharger(userId, chargerId);

  const evidence = EVIDENCE_TYPES.map((type) => {
    const photo = charger.verificationEvidence?.[type];

    return {
      type,
      uploaded: Boolean(photo?.image),
      uploadedAt: photo?.uploadedAt ?? null,
    };
  });

  return {
    evidence,
    updatedAt: charger.updatedAt,
  };
};

// Retrieve one private evidence photograph
export const getChargerEvidence = async (userId, chargerId, type) => {
  getEvidencePath(type);

  const charger = await getOwnedCharger(userId, chargerId);

  const photo = charger.verificationEvidence?.[type];

  if (!photo?.image) {
    throw evidenceError("EVIDENCE_NOT_FOUND", "Evidence photograph not found.");
  }

  return {
    image: Buffer.from(photo.image),
    contentType: photo.contentType,
  };
};

// Check draft ownership and current charger revision
export const requireEditableEvidence = async (
  userId,
  chargerId,
  expectedUpdatedAt,
) => {
  const filter = await getOwnedFilter(userId, chargerId);

  const charger = await Charger.findOne(filter)
    .select("status updatedAt")
    .lean();

  if (!charger) {
    throw evidenceError("CHARGER_NOT_FOUND", "Charger not found.");
  }

  if (charger.status !== "draft") {
    throw evidenceError(
      "CHARGER_NOT_EDITABLE",
      "Only draft charger evidence can be modified.",
    );
  }

  if (charger.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) {
    throw evidenceError(
      "EVIDENCE_CONFLICT",
      "Charger information has changed. Refresh and try again.",
    );
  }

  return {
    ...filter,
    status: "draft",
    updatedAt: new Date(expectedUpdatedAt),
  };
};

// Upload or replace one private evidence photograph
export const saveChargerEvidence = async (
  userId,
  chargerId,
  type,
  expectedUpdatedAt,
  photo,
) => {
  const path = getEvidencePath(type);

  const filter = await requireEditableEvidence(
    userId,
    chargerId,
    expectedUpdatedAt,
  );

  const charger = await Charger.findOneAndUpdate(
    filter,
    {
      $set: {
        [path]: photo,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  )
    .select("updatedAt")
    .lean();

  if (!charger) {
    throw evidenceError(
      "EVIDENCE_CONFLICT",
      "Charger information has changed. Refresh and try again.",
    );
  }

  return {
    type,
    uploaded: true,
    uploadedAt: photo.uploadedAt,
    updatedAt: charger.updatedAt,
  };
};

// Remove one evidence photograph from an editable draft
export const removeChargerEvidence = async (
  userId,
  chargerId,
  type,
  expectedUpdatedAt,
) => {
  const path = getEvidencePath(type);

  const filter = await requireEditableEvidence(
    userId,
    chargerId,
    expectedUpdatedAt,
  );

  const charger = await Charger.findOneAndUpdate(
    filter,
    {
      $unset: {
        [path]: 1,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  )
    .select("updatedAt")
    .lean();

  if (!charger) {
    throw evidenceError(
      "EVIDENCE_CONFLICT",
      "Charger information has changed. Refresh and try again.",
    );
  }

  return {
    type,
    uploaded: false,
    uploadedAt: null,
    updatedAt: charger.updatedAt,
  };
};
