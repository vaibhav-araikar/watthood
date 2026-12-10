import mongoose from "mongoose";

import chargerConfigurationModelSchema from "./chargerConfiguration.schema.js";

import { chargerConfigurationSchema } from "../validators/chargerConfiguration.validator.js";

import { CONNECTOR_TYPES } from "./vehicle.model.js";

import chargerEvidenceSchema from "./chargerEvidence.schema.js";

// Supported charger application statuses
export const CHARGER_STATUSES = [
  "draft",
  "pending_review",
  "approved",
  "rejected",
  "suspended",
];

// Supported electric charging current types
export const CHARGING_TYPES = ["ac", "dc"];

// Supported charger availability states
export const AVAILABILITY_STATUSES = [
  "offline",
  "available",
  "occupied",
  "maintenance",
];

// Store fixed charger coordinates using GeoJSON
const locationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
      default: "Point",
    },

    coordinates: {
      type: [Number],
      required: true,
      default: undefined,

      validate: {
        validator: (values) =>
          Array.isArray(values) &&
          values.length === 2 &&
          values.every(Number.isFinite) &&
          values[0] >= -180 &&
          values[0] <= 180 &&
          values[1] >= -90 &&
          values[1] <= 90,

        message: "Invalid charger coordinates",
      },
    },
  },
  {
    _id: false,
  },
);

// Store the actual installed charger address
const chargerAddressSchema = new mongoose.Schema(
  {
    addressLine1: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    addressLine2: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },

    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },

    state: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },

    postalCode: {
      type: String,
      required: true,
      match: /^[1-9][0-9]{5}$/,
    },

    country: {
      type: String,
      enum: ["India"],
      default: "India",
    },
  },
  {
    _id: false,
  },
);

// Store registered electric vehicle charging equipment
const chargerSchema = new mongoose.Schema(
  {
    hostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Host",
      required: true,
      immutable: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    chargingType: {
      type: String,
      enum: CHARGING_TYPES,
      required: true,
    },

    connectorTypes: {
      type: [
        {
          type: String,
          enum: CONNECTOR_TYPES,
        },
      ],

      required: true,

      validate: {
        validator: (values) =>
          Array.isArray(values) &&
          values.length > 0 &&
          values.length <= CONNECTOR_TYPES.length &&
          new Set(values).size === values.length,

        message: "Provide valid and unique charging connectors",
      },
    },

    powerKW: {
      type: Number,
      required: true,
      min: 0.1,
      max: 500,
    },

    // Store monetary amounts in integer paise
    pricePerKWhPaise: {
      type: Number,
      required: true,
      min: 1,
      max: 10000,

      validate: {
        validator: Number.isSafeInteger,
        message: "Charging price must be an integer in paise",
      },
    },

    currency: {
      type: String,
      enum: ["INR"],
      default: "INR",
    },

    address: {
      type: chargerAddressSchema,
      required: true,
    },

    // Coordinates will be added during location confirmation
    location: {
      type: locationSchema,
      default: undefined,
    },

    locationSource: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    locationConfirmedAt: {
      type: Date,
      default: null,
    },

    locationVerified: {
      type: Boolean,
      default: false,
    },

    locationVerifiedAt: {
      type: Date,
      default: null,
    },

    // Store private charger verification evidence
    verificationEvidence: {
      type: chargerEvidenceSchema,
      default: undefined,

      // Never return private evidence in normal charger queries
      select: false,
    },

    // Store equipment, metering, safety and operating hours
    configuration: {
      type: chargerConfigurationModelSchema,
      default: undefined,

      validate: {
        validator: (value) =>
          chargerConfigurationSchema.safeParse(
            value?.toObject ? value.toObject() : value,
          ).success,

        message: "Invalid charger configuration",
      },
    },

    landmark: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },

    accessInstructions: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    confirmsSafeAccess: {
      type: Boolean,
      default: false,
    },

    acceptInstantBookings: {
      type: Boolean,
      default: false,
    },

    acceptScheduledBookings: {
      type: Boolean,
      default: false,
    },

    availabilityStatus: {
      type: String,
      enum: AVAILABILITY_STATUSES,
      default: "offline",
    },

    status: {
      type: String,
      enum: CHARGER_STATUSES,
      default: "draft",
    },

    submittedAt: {
      type: Date,
      default: null,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    reviewNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "chargers",
  },
);

// Retrieve chargers belonging to a particular host
chargerSchema.index({
  hostId: 1,
  archivedAt: 1,
  createdAt: -1,
});

// Support future nearby charger discovery
chargerSchema.index({
  location: "2dsphere",
});

// Optimize charger approval and availability queries
chargerSchema.index({
  status: 1,
  availabilityStatus: 1,
  archivedAt: 1,
});

const Charger = mongoose.model("Charger", chargerSchema);

export default Charger;
