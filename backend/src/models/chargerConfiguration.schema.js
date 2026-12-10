import mongoose from "mongoose";

import { METERING_TYPES } from "../validators/chargerConfiguration.validator.js";

// Store charging equipment information
const equipmentSchema = new mongoose.Schema(
  {
    manufacturer: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },

    model: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
  },
  {
    _id: false,
    strict: "throw",
  },
);

// Store energy metering information
const meteringSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: METERING_TYPES,
      required: true,
    },
  },
  {
    _id: false,
    strict: "throw",
  },
);

// Store safety declarations without granting verification
const safetySchema = new mongoose.Schema(
  {
    acceptsElectricalSafetyRequirements: {
      type: Boolean,
      required: true,
    },

    confirmsEquipmentCondition: {
      type: Boolean,
      required: true,
    },

    agreesToProvideEvidence: {
      type: Boolean,
      required: true,
    },
  },
  {
    _id: false,
    strict: "throw",
  },
);

// Store individual operating time slots
const operatingSlotSchema = new mongoose.Schema(
  {
    day: {
      type: Number,
      required: true,
      min: 1,
      max: 7,
    },

    opensAt: {
      type: String,
      required: true,
    },

    closesAt: {
      type: String,
      required: true,
    },
  },
  {
    _id: false,
    strict: "throw",
  },
);

// Store complete charger operational configuration
const chargerConfigurationSchema = new mongoose.Schema(
  {
    equipment: {
      type: equipmentSchema,
      required: true,
    },

    metering: {
      type: meteringSchema,
      required: true,
    },

    safety: {
      type: safetySchema,
      required: true,
    },

    timeZone: {
      type: String,
      enum: ["Asia/Kolkata"],
      default: "Asia/Kolkata",
      required: true,
    },

    operatingHours: {
      type: [operatingSlotSchema],
      required: true,
      default: undefined,
    },
  },
  {
    _id: false,
    strict: "throw",
  },
);

export default chargerConfigurationSchema;
