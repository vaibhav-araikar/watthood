import test from 'node:test';
import assert from 'node:assert/strict';
import {BookingSafetyConflict,validateSafetyBatch,validateHeldSlots} from '../src/utils/bookingSafety.js';
const start=new Date('2030-01-01T10:00:00.000Z');
const booking={_id:'b',chargerId:'c',startsAt:start,endsAt:new Date(+start+3600000),status:'confirmed'};
const held=[0,1].map(i=>({bookingId:'b',chargerId:'c',startsAt:new Date(+start+i*1800000)}));
test('Safety cancellation permits pending and confirmed reservations',()=>assert.doesNotThrow(()=>validateSafetyBatch([{status:'requested'},booking])));
test('Safety cancellation refuses active sessions',()=>assert.throws(()=>validateSafetyBatch([{status:'in_progress'}]),{status:409}));
test('Safety cancellation bounds transaction size',()=>assert.throws(()=>validateSafetyBatch(Array(101).fill(booking)),{status:409}));
test('Safety cancellation validates exact held slots regardless of order',()=>assert.equal(validateHeldSlots(booking,[...held].reverse()),2));
test('Safety cancellation refuses missing slots',()=>assert.throws(()=>validateHeldSlots(booking,held.slice(0,1)),{status:409}));
test('Safety cancellation refuses duplicate slot times',()=>assert.throws(()=>validateHeldSlots(booking,[held[0],held[0]]),{status:409}));
test('Safety cancellation refuses wrong charger or booking',()=>{for(const patch of [{chargerId:'wrong'},{bookingId:'wrong'}])assert.throws(()=>validateHeldSlots(booking,[held[0],{...held[1],...patch}]),{status:409});});

test('Safety integrity conflicts use explicit domain error type',()=>assert.throws(()=>validateHeldSlots(booking,[]),error=>error instanceof BookingSafetyConflict && error.status===409));
