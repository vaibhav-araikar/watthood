import mongoose from 'mongoose';

export function sessionReviewFixture() {
  const id = () => new mongoose.Types.ObjectId();
  const at = minutes => new Date(Date.now() - minutes * 60000);
  const host = { _id: id(), userId: id(), status: 'approved' };
  const charger = { _id: id(), hostId: host._id };
  const common = { hostId: host._id, chargerId: charger._id, vehicleId: id(),
    driverId: id(), pricePerKWhPaise: 800, status: 'completed' };
  const booking = { _id: id(), ...common };
  const session = { _id: id(), ...common, bookingId: booking._id, initialReadingId: id(), finalReadingId: id(),
    checkedInAt: at(70), startedAt: at(65), endedAt: at(5), energyConsumedWh: 3500, electricityCostPaise: 2800 };
  const reading = { sessionId: session._id, chargerId: charger._id, submittedBy: host.userId,
    verifiedBy: common.driverId, source: 'manual', verificationStatus: 'verified' };
  const initial = { ...reading, _id: session.initialReadingId, readingType: 'initial', evidenceId: String(id()),
    recordedAt: at(68), verifiedAt: at(67), readingWh: 120000 };
  const final = { ...reading, _id: session.finalReadingId, readingType: 'final', evidenceId: String(id()),
    recordedAt: at(4), verifiedAt: at(3), readingWh: 123500 };
  return { session, booking, host, charger, initial, final };
}
