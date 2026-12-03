import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    role: {
      type: String,
      enum: ["driver", "pending_host", "verified_host"],
      default: "driver",
    },

    profileImage: {
      type: String,
      default: null,
    },

    emailVerifiedAt: {
      type: Date,
      default: null,
    },

    phoneVerifiedAt: {
      type: Date,
      default: null,
    },

    accountStatus: {
      type: String,
      enum: ["active", "suspended", "deletion_pending"],
      default: "active",
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,

    toJSON: {
      transform: (document, returnedObject) => {
        // Never expose password hash
        delete returnedObject.passwordHash;
        delete returnedObject.__v;

        return returnedObject;
      },
    },
  },
);

const User = mongoose.model("User", userSchema);

export default User;
