import mongoose from "mongoose";

// Supported electric vehicle categories
export const VEHICLE_TYPES = [
  "car",
  "two_wheeler",
  "three_wheeler",
  "other",
];

// Supported charging connector identifiers
export const CONNECTOR_TYPES = [
  "type1",
  "type2",
  "ccs1",
  "ccs2",
  "chademo",
  "gbt_ac",
  "gbt_dc",
  "nacs",
  "other",
];

// Store electric vehicles belonging to registered users
const vehicleSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    manufacturer: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 60,
    },

    model: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 80,
    },

    nickname: {
      type: String,
      trim: true,
      maxlength: 40,
      default: "",
    },

    vehicleType: {
      type: String,
      enum: VEHICLE_TYPES,
      required: true,
    },

    batteryCapacityKWh: {
      type: Number,
      required: true,
      min: 0.1,
      max: 500,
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

    isDefault: {
      type: Boolean,
      default: false,
    },

    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "vehicles",
  },
);

// Optimize vehicle retrieval for each user
vehicleSchema.index({
  userId: 1,
  archivedAt: 1,
  createdAt: -1,
});

// Allow only one default vehicle per user
vehicleSchema.index(
  {
    userId: 1,
  },
  {
    unique: true,

    partialFilterExpression: {
      isDefault: true,
    },
  },
);

// Export vehicle database model
const Vehicle = mongoose.model(
  "Vehicle",
  vehicleSchema,
);

export default Vehicle;
