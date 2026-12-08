import mongoose from "mongoose";

import {
  SUPPORTED_REDUCED_MOTION,
  SUPPORTED_TIME_ZONES,
  SUPPORTED_DISTANCE_UNITS,
  SUPPORTED_SEARCH_RADIUS_KM,
  DEFAULT_APPEARANCE_PREFERENCES,
  DEFAULT_REGIONAL_PREFERENCES,
  DEFAULT_CHARGING_PREFERENCES,
} from "../utils/accountPreferences.js";

// Account appearance and accessibility preferences
const appearancePreferenceSchema = new mongoose.Schema(
  {
    reducedMotion: {
      type: String,
      enum: SUPPORTED_REDUCED_MOTION,
      required: true,
      default:
        DEFAULT_APPEARANCE_PREFERENCES.reducedMotion,
    },
  },

  {
    _id: false,
  },
);

// Account regional preferences
const regionalPreferenceSchema = new mongoose.Schema(
  {
    timeZone: {
      type: String,
      enum: SUPPORTED_TIME_ZONES,
      required: true,
      default:
        DEFAULT_REGIONAL_PREFERENCES.timeZone,
    },
  },

  {
    _id: false,
  },
);

// Account charging and discovery preferences
const chargingPreferenceSchema = new mongoose.Schema(
  {
    distanceUnit: {
      type: String,
      enum: SUPPORTED_DISTANCE_UNITS,
      required: true,
      default:
        DEFAULT_CHARGING_PREFERENCES.distanceUnit,
    },

    searchRadiusKm: {
      type: Number,
      enum: SUPPORTED_SEARCH_RADIUS_KM,
      required: true,
      default:
        DEFAULT_CHARGING_PREFERENCES.searchRadiusKm,
    },
  },

  {
    _id: false,
  },
);

// Store account-level application preferences
const accountPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      immutable: true,
    },

    appearance: {
      type: appearancePreferenceSchema,
      required: true,
      default: () => ({}),
    },

    regional: {
      type: regionalPreferenceSchema,
      required: true,
      default: () => ({}),
    },

    charging: {
      type: chargingPreferenceSchema,
      required: true,
      default: () => ({}),
    },
  },

  {
    timestamps: true,

    collection: "accountPreferences",

    toJSON: {
      transform: (document, returnedObject) => {
        // Remove internal document version
        delete returnedObject.__v;

        return returnedObject;
      },
    },
  },
);

const AccountPreference = mongoose.model(
  "AccountPreference",
  accountPreferenceSchema,
);

export default AccountPreference;
