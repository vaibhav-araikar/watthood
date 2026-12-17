import test from 'node:test';
import assert from 'node:assert/strict';
import {validateStart,hasOccupancyIndex} from '../src/utils/chargingStart.js';
import {OCCUPIED_SESSION_STATES} from '../src/utils/chargingSession.js';
function fixture(){
 const start=new Date('2026-12-17T10:00:00Z'), now=new Date(+start+60000), end=new Date(+start+1800000);
 return {now,charging:{_id:'s',bookingId:'b',hostId:'h',driverId:'d',chargerId:'c',status:'ready_to_start',revision:3,checkedInAt:start,startedAt:null,initialReadingId:'r'},booking:{_id:'b',status:'confirmed',startsAt:start,endsAt:end,chargerId:'c'},host:{_id:'h',userId:'u'},authorization:{sessionRevision:2,consumedAt:+start+1000,expiresAt:+start+5000},reading:{_id:'r',sessionId:'s',chargerId:'c',submittedBy:'u',readingType:'initial',source:'manual',readingWh:1000,verificationStatus:'verified',verifiedBy:'d',recordedAt:new Date(+start+2000),verifiedAt:new Date(+start+3000),evidenceId:'e'},evidence:{_id:'e',sessionId:'s',chargerId:'c',submittedBy:'u'},held:[{bookingId:'b',chargerId:'c',startsAt:start}]};
}
const conflict=f=>assert.throws(()=>validateStart(f),e=>e.status===409);
test('Start records server timestamp',()=>{const f=fixture();assert.deepEqual(validateStart(f),{status:'in_progress',startedAt:f.now});});
test('Reject unready or cancelled state',()=>{const f=fixture();f.charging.status='checked_in';conflict(f);f.charging.status='ready_to_start';f.booking.status='cancelled';conflict(f);});
test('Reject stale consumed authorization',()=>{const f=fixture();f.authorization.sessionRevision=1;conflict(f);});
test('Reject unverified or wrong participant reading',()=>{const f=fixture();f.reading.verifiedBy='u';conflict(f);f.reading.verifiedBy='d';f.reading.verificationStatus='pending';conflict(f);});
test('Reject incorrect evidence binding',()=>{const f=fixture();f.evidence.chargerId='other';conflict(f);});
test('Reject missing or substituted slots',()=>{const f=fixture();f.held=[];conflict(f);f.held=[{bookingId:'b',chargerId:'other',startsAt:f.booking.startsAt}];conflict(f);});
test('Reject expired booking and invalid chronology',()=>{const f=fixture();f.now=f.booking.endsAt;conflict(f);f.now=new Date(+f.booking.startsAt+60000);f.reading.recordedAt=new Date(+f.booking.startsAt-1);conflict(f);});
test('Require exact occupied partial unique index',()=>{const i={key:{chargerId:1},unique:true,partialFilterExpression:{status:{$in:OCCUPIED_SESSION_STATES}}};assert.equal(hasOccupancyIndex([i]),true);assert.equal(hasOccupancyIndex([{...i,unique:false}]),false);assert.equal(hasOccupancyIndex([{...i,partialFilterExpression:{status:'in_progress'}}]),false);});
