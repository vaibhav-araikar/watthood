// Controlled integration testing only. Never activate against an ordinary database.
export function bookingApiEnabled(env, databaseName) {
  return env.NODE_ENV === 'development' && env.BOOKING_API_TEST_ENABLED === 'true' && /^wh_test_[a-z0-9_]{1,30}$/.test(databaseName || '');
}
export function actionBody(action, body) {
  if (!['accept','reject','cancel'].includes(action) || !body || Object.keys(body).length !== 1 || !Object.hasOwn(body,'revision') || !Number.isSafeInteger(body.revision) || body.revision < 0) {
    throw Object.assign(new Error('Invalid booking action'), {status:400});
  }
  return {action,revision:body.revision};
}
// Explicit allowlist: no addresses, contact information, session data or idempotency keys.
export function publicBooking(record) {
  return {id:String(record._id), chargerId:String(record.chargerId), vehicleId:String(record.vehicleId), status:record.status, connector:record.connector, startsAt:record.startsAt, endsAt:record.endsAt, responseDeadline:record.responseDeadline, revision:record.revision, powerKW:record.powerKW, pricePerKWhPaise:record.pricePerKWhPaise, currency:record.currency};
}
