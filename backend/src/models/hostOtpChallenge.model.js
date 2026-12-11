import mongoose from "mongoose";

// Separate host activation challenges from account verification challenges
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  hostId: { type: mongoose.Schema.Types.ObjectId, ref: "Host", required: true },
  applicationUpdatedAt: { type: Date, required: true },
  destination: { type: String, required: true },
  challengeId: { type: String, required: true },
  otpHash: { type: String, required: true, select: false },
  attempts: { type: Number, default: 0, min: 0 },
  maxAttempts: { type: Number, default: 5, min: 1 },
  resendAvailableAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  deliveredAt: { type: Date, default: null },
  consumedAt: { type: Date, default: null },
}, {
  timestamps: true,
  collection: "hostOtpChallenges",
  toJSON: {
    transform: (_document, result) => {
      delete result.otpHash;
      delete result.__v;
      return result;
    },
  },
});

// Only one active or recently consumed challenge per host account
schema.index({ userId: 1 }, { unique: true });
// Expiry is also enforced explicitly during verification
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("HostOtpChallenge", schema);
