import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { SLOT_MS,bookingSlots } from '../src/utils/booking.js';
import { canReconcile,scanOptions } from '../src/utils/bookingReconciliation.js';
import { reconcileEndedBookings } from '../src/services/bookingReconciliation.service.js';
import Receipt from '../src/models/bookingReconciliation.model.js';

const oid = () => new mongoose.Types.ObjectId();
function fixture(status = null,count = 2) {
  const endsAt = new Date(20*SLOT_MS),startsAt = new Date(+endsAt-count*SLOT_MS);
  const links = { chargerId:oid(),hostId:oid(),driverId:oid(),vehicleId:oid(),
    pricePerKWhPaise:1000,powerKW:7.4,currency:'INR' };
  const booking = { ...links,_id:oid(),status:'confirmed',revision:1,startsAt,endsAt };
  const charger = { _id:links.chargerId,hostId:links.hostId,availabilityStatus:'available' };
  const charging = status ? { ...links,_id:oid(),bookingId:booking._id,status,revision:2,
    checkedInAt:status === 'awaiting_arrival' ? null : startsAt,
    initialReadingId:status === 'ready_to_start' ? oid() : null } : null;
  const held = bookingSlots(startsAt,endsAt).map(time => ({ _id:oid(),startsAt:time,
    bookingId:booking._id,chargerId:charger._id }));
  return { booking,charger,charging,held,now:endsAt };
}

test('Only an elapsed confirmed window can release reservations',() => {
  const f = fixture();
  assert.ok(canReconcile(f));
  for (const now of [new Date(+f.now-1),new Date(NaN),null]) assert.equal(canReconcile({...f,now}),false);
  for (const status of ['requested','in_progress','completed','cancelled','no_show','expired','rejected']) {
    assert.equal(canReconcile({...f,booking:{...f.booking,status}}),false);
  }
});
test('Allow all prestart states and preserve caller data',() => {
  for (const status of [null,'awaiting_arrival','checked_in','awaiting_authorization','ready_to_start']) {
    const f = fixture(status,16);
    f.held.reverse();
    const original = JSON.stringify(f);
    assert.ok(canReconcile(f));
    assert.equal(JSON.stringify(f),original);
  }
});
test('Block occupied, stopped, terminal and unknown sessions',() => {
  for (const status of ['in_progress','awaiting_final_verification','disputed','completed','cancelled','other']) {
    assert.equal(canReconcile(fixture(status)),false);
  }
});
test('Never assume zero consumption means charging did not start',() => {
  const f = fixture('checked_in');
  for (const [key,value] of Object.entries({ startedAt:f.now,endedAt:f.now,finalReadingId:oid(),energyConsumedWh:0,
    electricityCostPaise:0,platformFeePaise:0,initialReadingId:oid(),checkedInAt:f.now })) {
    assert.equal(canReconcile({...f,charging:{...f.charging,[key]:value}}),false);
  }
});
test('Reject mismatched session references and terms',() => {
  const f = fixture('ready_to_start');
  for (const key of ['bookingId','chargerId','vehicleId','driverId','hostId','pricePerKWhPaise','powerKW','currency']) {
    assert.equal(canReconcile({...f,charging:{...f.charging,[key]:oid()}}),false);
  }
  f.charging.initialReadingId = null;
  assert.equal(canReconcile(f),false);
});
test('Reject invalid dates and invalid or exhausted revisions',() => {
  const f = fixture('checked_in');
  for (const revision of [-1,0.5,undefined,Number.MAX_SAFE_INTEGER]) {
    for (const key of ['booking','charging']) assert.equal(canReconcile({...f,[key]:{...f[key],revision}}),false);
  }
  f.booking.startsAt = new Date(+f.booking.startsAt+1);
  assert.equal(canReconcile(f),false);
});
test('Deny incomplete, extra, overlapping, foreign and malformed holds',() => {
  const f = fixture(),[a,b] = f.held;
  for (const held of [[a],[a,b,b],[a,a],[a,{...b,chargerId:oid()}],[a,{...b,bookingId:oid()}],
    [a,{...b,startsAt:+b.startsAt}],[a,{...b,startsAt:f.now}]]) assert.equal(canReconcile({...f,held}),false);
});
test('Require matching equipment and a known unoccupied status',() => {
  const f = fixture();
  for (const change of [{_id:oid()},{hostId:oid()},{availabilityStatus:'occupied'},{availabilityStatus:null}]) {
    assert.equal(canReconcile({...f,charger:{...f.charger,...change}}),false);
  }
});
test('Bound internal work and reject caller-defined clocks and invalid cursors',() => {
  const after = { _id:oid(),endsAt:new Date() };
  assert.deepEqual(scanOptions({limit:50,after}),{limit:50,after});
  for (const options of [null,{limit:0},{limit:51},{limit:1.2},{after:{}},{after:{...after,_id:'bad'}},
    {after:{...after,endsAt:'today'}},{now:new Date()}]) assert.throws(() => scanOptions(options));
});
test('Refuse access without a dedicated connected test database',async () => {
  await assert.rejects(reconcileEndedBookings(),/disabled/);
});
test('Guard receipt mutation and hide internal references',async () => {
  assert.equal(JSON.stringify(new Receipt({_id:oid()})),'{}');
  await assert.rejects(Receipt.deleteMany({}),/append-only/);
  await assert.rejects(Receipt.updateOne({},{revision:3}),/append-only/);
});
