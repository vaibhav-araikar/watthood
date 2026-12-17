import test from 'node:test';
import assert from 'node:assert/strict';
import {completionAmounts} from '../src/utils/chargingCompletion.js';
function fixture(){
 const date=n=>new Date(n*1000),charging={_id:'s',chargerId:'c',driverId:'d',status:'awaiting_final_verification',initialReadingId:'i',finalReadingId:'f',checkedInAt:date(0),startedAt:date(10),endedAt:date(3610),powerKW:7.4,pricePerKWhPaise:1000};
 const base={sessionId:'s',chargerId:'c',submittedBy:'h',verifiedBy:'d',source:'manual',verificationStatus:'verified'};
 const initial={...base,_id:'i',readingType:'initial',readingWh:100000,evidenceId:'ei',recordedAt:date(1),verifiedAt:date(5)};
 const final={...base,_id:'f',readingType:'final',readingWh:105000,evidenceId:'ef',recordedAt:date(3611),verifiedAt:date(3612)};
 const evidence={sessionId:'s',chargerId:'c',submittedBy:'h'};
 return {charging,initial,latest:initial,final,initialEvidence:{...evidence,_id:'ei'},finalEvidence:{...evidence,_id:'ef'},hostUserId:'h',now:date(4000)};
}
test('Calculate verified final subtotal and duration, leave fee null',()=>assert.deepEqual(completionAmounts(fixture()),{energyConsumedWh:5000,electricityCostPaise:5000,platformFeePaise:null,durationSeconds:3600}));
test('Reject disputed and completed sessions',()=>{for(const status of ['disputed','completed']){const x=fixture();x.charging.status=status;assert.throws(()=>completionAmounts(x));}});
test('Reject missing or substituted final reference',()=>{const x=fixture();x.charging.finalReadingId='other';assert.throws(()=>completionAmounts(x));});
test('Reject unverified and self-verified final readings',()=>{for(const fields of [{verificationStatus:'pending'},{verifiedBy:'h'}]){const x=fixture();Object.assign(x.final,fields);assert.throws(()=>completionAmounts(x));}});
test('Reject cross-session and substituted evidence',()=>{for(const fields of [{sessionId:'other'},{_id:'other'}]){const x=fixture();Object.assign(x.finalEvidence,fields);assert.throws(()=>completionAmounts(x));}});
test('Reject decreasing and implausible final readings',()=>{for(const readingWh of [99999,120000]){const x=fixture();x.final.readingWh=readingWh;assert.throws(()=>completionAmounts(x));}});
test('Reject pre-existing settlement amounts',()=>{const x=fixture();x.charging.electricityCostPaise=0;assert.throws(()=>completionAmounts(x));});
test('Reject final reading below verified intermediate',()=>{const x=fixture();x.latest={...x.initial,_id:'m',readingType:'intermediate',readingWh:106000,recordedAt:new Date(3000000),verifiedAt:new Date(3001000)};assert.throws(()=>completionAmounts(x));});
test('Accept zero consumption without inventing fees',()=>{const x=fixture();x.final.readingWh=x.initial.readingWh;assert.equal(completionAmounts(x).electricityCostPaise,0);});
