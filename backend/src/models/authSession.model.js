import mongoose from "mongoose";

const authSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    refreshTokenHash: {
      type: String,
      required: true,
      select: false,
    },

    usedTokenHashes: {
      type: [String],
      default: [],
      select: false,
    },

    userAgent: {
      type: String,
      maxlength: 512,
      default: null,
    },

    lastUsedAt: {
      type: Date,
      default: Date.now,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    revokedAt: {
      type: Date,
      default: null,
    },

    revokeReason: {
      type: String,
      enum: [
        "logout",
        "logout_all",
        "token_reuse",
        "password_reset",
        "password_change",
        "email_change",
        "account_suspended",
        "rotation_limit",
      ],
      default: null,
    },
  },

  {
    timestamps: true,
    collection: "authSessions",

    toJSON: {
      transform: (document, returnedObject) => {
        // Never expose refresh token hashes
        delete returnedObject.refreshTokenHash;
        delete returnedObject.usedTokenHashes;
        delete returnedObject.__v;

        return returnedObject;
      },
    },
  },
);

// Automatically remove expired sessions
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Find active sessions belonging to a user
authSessionSchema.index({
  userId: 1,
  revokedAt: 1,
});

const AuthSession = mongoose.model("AuthSession", authSessionSchema);

export default AuthSession;
