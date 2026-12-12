import mongoose from "mongoose";

// Separate email-change codes from registration and host activation codes
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AuthSession", required: true },
  challengeId: { type: String, required: true },
  oldEmail: { type: String, required: true },
  newEmail: { type: String, required: true },
  emailVerifiedAt: { type: Date, required: true },
  credentialFingerprint: { type: String, required: true, select: false },
  oldOtpHash: { type: String, required: true, select: false },
  newOtpHash: { type: String, required: true, select: false },
  attempts: { type: Number, default: 0, min: 0 },
  expiresAt: { type: Date, required: true },
  resendAvailableAt: { type: Date, required: true },
  deliveredAt: { type: Date, default: null },
  consumedAt: { type: Date, default: null },
}, {
  timestamps: true,
  collection: "emailChangeChallenges",
  toJSON: { transform: (_doc, result) => {
    delete result.credentialFingerprint;
    delete result.oldOtpHash;
    delete result.newOtpHash;
    delete result.__v;
    return result;
  } },
});

schema.index({ userId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("EmailChangeChallenge", schema);
