import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Session from '../src/models/chargingSession.model.js';
import Reading from '../src/models/meterReading.model.js';
const id=()=>new mongoose.Types.ObjectId();
const now=new Date();
const session=()=>new Session({bookingId:id(),driverId:id(),hostId:id(),chargerId:id(),vehicleId:id(),pricePerKWhPaise:1000,powerKW:7.4});
const reading=()=>new Reading({sessionId:id(),chargerId:id(),submittedBy:id(),readingType:'initial',readingWh:1450200,source:'manual',evidenceId:'test_evidence_123456',recordedAt:now});
test('Valid charging session foundation defaults',async()=>{const s=session();await s.validate();assert.equal(s.status,'awaiting_arrival');assert.equal(s.energyConsumedWh,null);assert.equal(s.electricityCostPaise,null);assert.equal(s.platformFeePaise,null);assert.equal(s.revision,0);});
test('Session rejects start without verified baseline reference and check-in',async()=>{const s=session();s.status='in_progress';await assert.rejects(s.validate());});
test('Session rejects reversed chronology',async()=>{const s=session();s.checkedInAt=now;s.startedAt=new Date(+now-1000);await assert.rejects(s.validate());});
test('Session rejects premature final billing amounts',async()=>{const s=session();s.electricityCostPaise=100;await assert.rejects(s.validate());});
test('Session declares unique booking and occupied charger indexes',()=>{const ix=Session.schema.indexes();assert.ok(ix.some(([k,o])=>k.bookingId===1&&o.unique));assert.ok(ix.some(([k,o])=>k.chargerId===1&&o.unique&&o.partialFilterExpression.status.$in.includes('disputed')));});
test('Valid manual meter reading defaults to pending',async()=>{const r=reading();await r.validate();assert.equal(r.verificationStatus,'pending');});
test('Meter rejects negative and fractional values',async()=>{for(const v of [-1,1.5]){const r=reading();r.readingWh=v;await assert.rejects(r.validate());}});
test('Meter rejects self-verification',async()=>{const r=reading();r.verificationStatus='verified';r.verifiedBy=r.submittedBy;r.verifiedAt=now;await assert.rejects(r.validate());});
test('Meter accepts independently verified reading',async()=>{const r=reading();r.verificationStatus='verified';r.verifiedBy=id();r.verifiedAt=now;await r.validate();});
test('Meter declares unique verified initial/final index',()=>{assert.ok(Reading.schema.indexes().some(([k,o])=>k.sessionId===1&&k.readingType===1&&o.unique&&o.partialFilterExpression.verificationStatus==='verified'));});

test('Nullable billing fields reject invalid integers and revision remains required',async()=>{for(const key of ['energyConsumedWh','electricityCostPaise','platformFeePaise','revision']){const validator=Session.schema.path(key).validators.find(v=>v.type==='user defined').validator;for(const value of [-1,1.5,NaN,Number.MAX_SAFE_INTEGER+1])assert.equal(validator(value),false);assert.equal(validator(0),true);assert.equal(validator(null),key!=='revision');}const s=session();s.revision=null;await assert.rejects(s.validate());});

// Regression: hydration must not apply an immutable default before database fields load.
test('Hydrate persisted manual meter reading without immutable default error',async()=>{const original=reading();await original.validate();const loaded=Reading.hydrate(original.toObject());await loaded.validate();assert.equal(loaded.source,'manual');loaded.verificationStatus='verified';loaded.verifiedBy=id();loaded.verifiedAt=now;await loaded.validate();});
test('Meter source must be explicitly provided and supported',async()=>{for(const source of [undefined,'telemetry']){const r=new Reading({...reading().toObject(),source});await assert.rejects(r.validate(),e=>!!e.errors?.source);}});
test('Persisted meter source remains immutable',()=>{
  const loaded=Reading.hydrate(reading().toObject());
  assert.equal(loaded.isNew,false);
  assert.equal(Reading.schema.path('source').options.immutable,true);
  // Mongoose may record a setter error on the document instead of throwing immediately.
  try { loaded.source='telemetry'; } catch (error) { assert.equal(error.path,'source'); }
  assert.equal(loaded.source,'manual');
  assert.equal(loaded.isModified('source'),false);
});
