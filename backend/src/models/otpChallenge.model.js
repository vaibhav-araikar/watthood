import mongoose from "mongoose";

const otpChallengeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    channel: {
      type: String,
      enum: ["email", "phone"],
      required: true,
    },

    destination: {
      type: String,
      required: true,
      trim: true,
    },

    challengeId: {
      type: String,
      required: true,
    },

    otpHash: {
      type: String,
      required: true,
      select: false,
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },

    maxAttempts: {
      type: Number,
      default: 5,
      min: 1,
    },

    lastSentAt: {
      type: Date,
      default: Date.now,
    },

    resendAvailableAt: {
      type: Date,
      required: true,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    consumedAt: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
    collection: "otpChallenges",

    toJSON: {
      transform: (document, returnedObject) => {
        // Never expose OTP hash
        delete returnedObject.otpHash;
        delete returnedObject.__v;

        return returnedObject;
      },
    },
  },
);

// Allow only one OTP challenge per user and channel
otpChallengeSchema.index(
  {
    userId: 1,
    channel: 1,
  },
  {
    unique: true,
  },
);

// Automatically remove expired OTP challenges
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const OtpChallenge = mongoose.model("OtpChallenge", otpChallengeSchema);

export default OtpChallenge;
