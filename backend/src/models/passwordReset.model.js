import mongoose from "mongoose";

const passwordResetSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },

    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    consumedAt: {
      type: Date,
      default: null,
    },

    lastRequestedAt: {
      type: Date,
      default: Date.now,
    },
  },

  {
    timestamps: true,
    collection: "passwordResetTokens",

    toJSON: {
      transform: (document, returnedObject) => {
        // Never expose password reset token hash
        delete returnedObject.tokenHash;
        delete returnedObject.__v;

        return returnedObject;
      },
    },
  },
);

// Automatically remove expired reset tokens
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const PasswordReset = mongoose.model("PasswordReset", passwordResetSchema);

export default PasswordReset;
