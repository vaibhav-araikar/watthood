import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import Charger from '../models/charger.model.js';
import ChargingSession from '../models/chargingSession.model.js';
import MeterReading from '../models/meterReading.model.js';
import MeterEvidence from '../models/meterEvidence.model.js';
import NotificationOutbox from '../models/notificationOutbox.model.js';
import { Dispute } from '../models/dispute.model.js';
import Receipt from '../models/bookingReconciliation.model.js';
import { hasUniqueIndex } from '../utils/bookingReservation.js';
import { hasOccupancyIndex } from '../utils/chargingStart.js';
import { OCCUPIED_SESSION_STATES } from '../utils/chargingSession.js';
import { canReconcile, scanKey, scanOptions, reason } from '../utils/bookingReconciliation.js';
import { reconcileCancelledCharging } from './chargingRecovery.service.js';
import { enqueueBookingNotification } from './bookingNotification.service.js';

function requireTestDatabase(db) {
  const conn = mongoose.connection;
  if (process.env.NODE_ENV !== 'test' || process.env.BOOKING_RECONCILIATION_TEST_ENABLED !== 'true' ||
      conn.readyState !== 1 || !db || db !== conn.db || !/^wh_test_reconcile_[a-f0-9]{16}$/.test(db.databaseName)) {
    throw new Error('Isolated booking reconciliation is disabled');
  }
}

async function preflight(db) {
  const names = new Set((await db.listCollections({ type:'collection' },{ nameOnly:true }).toArray()).map(x => x.name));
  const required = [Booking,BookingSlot,Charger,ChargingSession,MeterReading,MeterEvidence,Dispute,NotificationOutbox,Receipt];
  if (!required.every(model => names.has(model.collection.name))) throw new Error('Missing reconciliation collection');
  const [bookings,slots,sessions,cases,readings] = await Promise.all([Booking,BookingSlot,ChargingSession,Dispute,MeterReading].map(m => m.collection.indexes()));
  const exact = (indexes,key) => indexes.some(i => !i.sparse && !i.hidden && !i.partialFilterExpression &&
    JSON.stringify(i.key) === JSON.stringify(key));
  if (!exact(cases,{bookingId:1}) || !exact(readings,{sessionId:1,recordedAt:1}) ||
      !exact(bookings,scanKey) || !exact(slots,{bookingId:1}) || !hasUniqueIndex(slots,{chargerId:1,startsAt:1}) ||
      !hasUniqueIndex(sessions,{bookingId:1}) || !hasOccupancyIndex(sessions)) {
    throw new Error('Missing reconciliation index');
  }
}

async function reconcileOne(candidate,db) {
  return mongoose.connection.transaction(async session => {
    requireTestDatabase(db);
    const now = new Date();
    const filter = { _id:candidate._id,status:'confirmed',endsAt:candidate.endsAt };
    const b = await Booking.findOne(filter).session(session).lean();
    if (!b || b.endsAt > now) return 'skipped';
    const charger = await Charger.findById(b.chargerId).session(session).lean();
    const charging = await ChargingSession.findOne({ bookingId:b._id }).session(session).lean();
    const held = await BookingSlot.find({ bookingId:b._id }).limit(17).session(session).lean();
    if (!canReconcile({ booking:b,charger,charging,held,now })) return 'held';
    if (await Dispute.exists({ bookingId:b._id }).session(session)) return 'held';
    if (await ChargingSession.exists({ chargerId:b.chargerId,status:{ $in:OCCUPIED_SESSION_STATES } }).session(session)) return 'held';
    if (charging) {
      const rows = await MeterReading.find({ sessionId:charging._id })
        .select('readingType verificationStatus chargerId evidenceId submittedBy verifiedBy')
        .limit(2).session(session).lean();
      const [reading] = rows;
      if (rows.length > 1 || (!!charging.initialReadingId !== (reading?.verificationStatus === 'verified'))) return 'held';
      if (reading) {
        if (!['awaiting_authorization','ready_to_start'].includes(charging.status) ||
            reading.readingType !== 'initial' || !['pending','verified'].includes(reading.verificationStatus) ||
            !b.chargerId.equals(reading.chargerId) || !mongoose.isObjectIdOrHexString(reading.evidenceId) ||
            !mongoose.isObjectIdOrHexString(reading.submittedBy) || b.driverId.equals(reading.submittedBy)) return 'held';
        if (charging.initialReadingId && (!charging.initialReadingId.equals(reading._id) ||
            !b.driverId.equals(reading.verifiedBy))) return 'held';
        const linked = await MeterEvidence.exists({ _id:reading.evidenceId,sessionId:charging._id,
          chargerId:b.chargerId,submittedBy:reading.submittedBy }).session(session);
        if (!linked) return 'held';
      }
    }

    // Share the booking and equipment write barriers used by check-in and start.
    const updated = await Booking.updateOne({ ...filter,revision:b.revision },
      { $set:{status:'cancelled'},$inc:{revision:1} },{ session,runValidators:true });
    if (updated.modifiedCount !== 1) throw new Error('Booking changed');
    const locked = await Charger.updateOne({ _id:b.chargerId,hostId:b.hostId,availabilityStatus:charger.availabilityStatus },
      { $inc:{__v:1} },{ session,timestamps:false });
    if (locked.modifiedCount !== 1) throw new Error('Equipment changed');
    await reconcileCancelledCharging(b,session);
    const removed = await BookingSlot.deleteMany({ bookingId:b._id,chargerId:b.chargerId,
      _id:{ $in:held.map(slot => slot._id) } },{ session });
    if (removed.deletedCount !== held.length) throw new Error('Holds changed');
    await Receipt.create([{ _id:b._id,revision:b.revision+1,endsAt:b.endsAt,reconciledAt:now,
      reason,releasedSlots:held.length,sessionCancelled:!!charging }],{ session });
    await enqueueBookingNotification(b,'cancelled',b.revision+1,session);
    requireTestDatabase(db);
    return 'released';
  },{ readPreference:'primary',readConcern:{level:'snapshot'},writeConcern:{w:'majority'} });
}

// Internal cursor only. Start a fresh sweep after next becomes null.
export async function reconcileEndedBookings(options) {
  const db = mongoose.connection.db;
  requireTestDatabase(db);
  const { limit,after } = scanOptions(options);
  await preflight(db);
  const filter = { status:'confirmed',endsAt:{ $lte:new Date() } };
  if (after) filter.$or = [{ endsAt:{ $gt:after.endsAt } },{ endsAt:after.endsAt,_id:{ $gt:after._id } }];
  const rows = await Booking.find(filter,{ _id:1,endsAt:1 }).sort({ endsAt:1,_id:1 })
    .hint(scanKey).limit(limit+1).lean();
  const counts = { released:0,held:0,skipped:0,failed:0 };
  for (const row of rows.slice(0,limit)) {
    requireTestDatabase(db);
    try {
      const outcome = await reconcileOne(row,db);
      counts[outcome]++;
    } catch {
      requireTestDatabase(db);
      counts.failed++;
    }
  }
  requireTestDatabase(db);
  return { ...counts,next:rows.length > limit ? rows[limit-1] : null };
}
