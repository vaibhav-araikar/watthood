import mongoose from "mongoose";

// Supported charger verification evidence categories
export const EVIDENCE_TYPES = [
  "charger",
  "connector",
  "meter",
  "installation",
  "safety_document",
];

export const MAX_EVIDENCE_BYTES = 750 * 1024;

// Store processed private verification photographs
const evidencePhotoSchema = new mongoose.Schema(
  {
    image: {
      type: Buffer,
      required: true,

      validate: {
        validator: (value) =>
          value.length > 0 && value.length <= MAX_EVIDENCE_BYTES,

        message: "Invalid evidence image size",
      },
    },

    contentType: {
      type: String,
      enum: ["image/webp"],
      required: true,
    },

    uploadedAt: {
      type: Date,
      required: true,
    },
  },
  {
    _id: false,
    strict: "throw",
  },
);

// Allow only one photograph per evidence category
const evidenceFields = Object.fromEntries(
  EVIDENCE_TYPES.map((type) => [
    type,
    {
      type: evidencePhotoSchema,
      default: undefined,
    },
  ]),
);

const chargerEvidenceSchema = new mongoose.Schema(evidenceFields, {
  _id: false,
  strict: "throw",
});

export default chargerEvidenceSchema;
