import { randomBytes } from 'node:crypto';

export function paymentFixture() {
  const id = () => randomBytes(12).toString('hex');
  const shared = {
    driverId: id(), hostId: id(), chargerId: id(), currency: 'INR', pricePerKWhPaise: 800
  };
  const booking = {
    ...shared, _id: id(), vehicleId: id(), status: 'completed',
    startsAt: new Date('2026-01-05T08:00:00Z')
  };
  const terms = {
    ...shared, _id: id(), bookingId: booking._id, mode: 'test', policyVersion: 'unit-v1',
    acceptedAt: new Date('2026-01-04T12:00:00Z'), feeBps: 500, testFeeTaxBps: 0
  };
  const session = {
    ...shared, _id: id(), bookingId: booking._id, vehicleId: booking.vehicleId,
    status: 'completed', checkedInAt: new Date('2026-01-05T07:59:00Z'),
    initialReadingId: id(), finalReadingId: id(), energyConsumedWh: 20000,
    electricityCostPaise: 16000, platformFeePaise: null
  };
  return { booking, session, terms };
}
