import mongoose from 'mongoose';
const ref = model => ({type: mongoose.Schema.Types.ObjectId, ref: model, required: true, immutable: true});
const schema = new mongoose.Schema({
  _id: {type: String, required: true, immutable: true},
  bookingId: ref('Booking'),
  driverId: ref('User'),
  hostId: ref('Host'),
  revision: {type: Number, min: 0, validate: Number.isSafeInteger, required: true, immutable: true},
  bookingStatus: {type: String, enum: ['requested','confirmed','rejected','cancelled','expired'], required: true, immutable: true},
  eventType: {type: String, enum: ['booking.status_changed'], required: true, immutable: true},
  state: {type: String, enum: ['pending','processed','dead_letter'], default: 'pending', required: true},
  attempts: {type:Number, default:0, min:0, max:5, validate:Number.isSafeInteger},
  nextAttemptAt: {type:Date, default:null},
  processedAt: {type:Date, default:null},
}, {timestamps: true, collection: 'notificationOutbox', strict: 'throw'});
schema.index({state: 1, createdAt: 1, _id: 1});
schema.index({state:1,nextAttemptAt:1,createdAt:1,_id:1});
schema.index({bookingId: 1, revision: 1});
export default mongoose.model('NotificationOutbox', schema);
