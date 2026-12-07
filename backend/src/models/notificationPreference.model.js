import mongoose from "mongoose";

import {
  DEFAULT_NOTIFICATION_CHANNELS,
  DEFAULT_NOTIFICATION_CATEGORIES,
} from "../utils/notificationPreferences.js";

// Notification delivery channel preferences
const notificationChannelSchema = new mongoose.Schema(
  {
    inApp: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CHANNELS.inApp,
    },

    email: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CHANNELS.email,
    },

    push: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CHANNELS.push,
    },
  },

  {
    _id: false,
  },
);

// Notification category preferences
const notificationCategorySchema = new mongoose.Schema(
  {
    bookingUpdates: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CATEGORIES.bookingUpdates,
    },

    chargingUpdates: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CATEGORIES.chargingUpdates,
    },

    nearbyChargingOpportunities: {
      type: Boolean,
      required: true,
      default:
        DEFAULT_NOTIFICATION_CATEGORIES.nearbyChargingOpportunities,
    },

    paymentUpdates: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CATEGORIES.paymentUpdates,
    },

    offersAndPromotions: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CATEGORIES.offersAndPromotions,
    },

    productUpdates: {
      type: Boolean,
      required: true,
      default: DEFAULT_NOTIFICATION_CATEGORIES.productUpdates,
    },
  },

  {
    _id: false,
  },
);

// Store account-level notification preferences
const notificationPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      immutable: true,
    },

    channels: {
      type: notificationChannelSchema,
      required: true,
      default: () => ({}),
    },

    categories: {
      type: notificationCategorySchema,
      required: true,
      default: () => ({}),
    },
  },

  {
    timestamps: true,

    collection: "notificationPreferences",

    toJSON: {
      transform: (document, returnedObject) => {
        // Remove internal document version
        delete returnedObject.__v;

        return returnedObject;
      },
    },
  },
);

const NotificationPreference = mongoose.model(
  "NotificationPreference",
  notificationPreferenceSchema,
);

export default NotificationPreference;
