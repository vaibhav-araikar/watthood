import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import ChargingSession from '../models/chargingSession.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import Vehicle from '../models/vehicle.model.js';
import AuthSession from '../models/authSession.model.js';
import { bookingError, hasUniqueIndex } from '../utils/bookingReservation.js';
import { parseCheckIn, planCheckIn } from '../utils/chargingCheckIn.js';
const lock = async (Model, filter, session) => {
  const result = await Model.updateOne(filter, {$inc:{__v:1}}, {session,timestamps:false});
  if (result.modifiedCount !== 1) throw bookingError(409, 'Check-in eligibility changed');
};
// Internal only. No route or production activation; arrival is self-reported, not proof of presence.
export async function checkInCharging(auth, bookingId, body) {
  const input = parseCheckIn(bookingId, body);
  if (!auth || auth.scope !== 'account' || !mongoose.isObjectIdOrHexString(auth.userId) || !mongoose.isObjectIdOrHexString(auth.sessionId)) throw bookingError(401, 'Account session required');
  const indexes = await ChargingSession.collection.indexes();
  if (!hasUniqueIndex(indexes,{bookingId:1})) throw bookingError(503,'Required charging session index missing');
  return mongoose.connection.transaction(async session => {
    const now = new Date();
    const actor = String(auth.userId);
    await lock(User,{_id:actor,accountStatus:'active',emailVerifiedAt:{$type:'date'},role:{$in:['driver','pending_host','verified_host']}},session);
    await lock(AuthSession,{_id:auth.sessionId,userId:actor,revokedAt:null,expiresAt:{$gt:now}},session);
    const booking = await Booking.findOne({_id:input.bookingId,driverId:actor}).session(session).lean();
    if (!booking) throw bookingError(404,'Booking not found');
    const host = await Host.findById(booking.hostId).session(session).lean();
    const owner = host && await User.findById(host.userId).session(session).lean();
    const driver = await User.findById(actor).session(session).lean();
    const charger = await Charger.findById(booking.chargerId).session(session).lean();
    const vehicle = await Vehicle.findById(booking.vehicleId).session(session).lean();
    const existing = await ChargingSession.findOne({bookingId:booking._id}).session(session).lean();
    const plan = planCheckIn({booking,host,owner,driver,charger,vehicle,now},input,actor,existing);
    await lock(Booking,{_id:booking._id,status:'confirmed',revision:input.revision},session);
    await lock(User,{_id:owner._id,accountStatus:'active',role:'verified_host'},session);
    await lock(Host,{_id:host._id,status:'approved'},session);
    await lock(Charger,{_id:charger._id,status:'approved',availabilityStatus:'available',acceptScheduledBookings:true,archivedAt:null},session);
    await lock(Vehicle,{_id:vehicle._id,userId:actor,archivedAt:null},session);
    const record = plan.replayed ? existing : (await ChargingSession.create([plan.document],{session}))[0];
    return {id:String(record._id),status:record.status,revision:record.revision,checkedInAt:record.checkedInAt,replayed:plan.replayed};
  });
}
