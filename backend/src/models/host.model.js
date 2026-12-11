import mongoose from "mongoose";

// Supported host application statuses
export const HOST_STATUSES = [
  "draft",
  "pending_review",
  "approved",
  "rejected",
];

// Supported property categories
export const PROPERTY_TYPES = [
  "independent_house",
  "apartment",
  "commercial",
  "other",
];

// Supported property authorization categories
export const PROPERTY_AUTHORIZATION_TYPES = [
  "owner",
  "tenant",
  "authorized_user",
];

// Store private host application address
const addressSchema = new mongoose.Schema(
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

// Store host application declarations
const declarationSchema = new mongoose.Schema(
  {
    hasPropertyPermission: {
      type: Boolean,
      default: false,
    },

    acceptsSafetyRequirements: {
      type: Boolean,
      default: false,
    },

    confirmsInformationAccuracy: {
      type: Boolean,
      default: false,
    },
  },
  {
    _id: false,
  },
);

// Store registered charging host applications
const hostSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    displayName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },

    propertyType: {
      type: String,
      enum: PROPERTY_TYPES,
      required: true,
    },

    propertyAuthorization: {
      type: String,
      enum: PROPERTY_AUTHORIZATION_TYPES,
      required: true,
    },

    address: {
      type: addressSchema,
      required: true,
    },

    declarations: {
      type: declarationSchema,
      default: () => ({}),
    },

    status: {
      type: String,
      enum: HOST_STATUSES,
      default: "draft",
    },

    submittedAt: {
      type: Date,
      default: null,
    },

    // Record email-based host account activation separately from manual review
    activationMethod: {
      type: String,
      enum: ["email_otp", "manual_review"],
      default: null,
    },

    hostEmailVerifiedAt: {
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
  },
  {
    timestamps: true,
    collection: "hosts",
  },
);

// Allow only one host profile per registered account
hostSchema.index(
  {
    userId: 1,
  },
  {
    unique: true,
  },
);

// Optimize host application review queries
hostSchema.index({
  status: 1,
  submittedAt: 1,
});

const Host = mongoose.model("Host", hostSchema);

export default Host;
