import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReservation,sameReservation,hasUniqueIndex} from '../src/utils/bookingReservation.js';
const input={chargerId:'123456789012345678901234',vehicleId:'123456789012345678901235',connector:'type2',startsAt:'2027-01-04T04:30:00.000Z',endsAt:'2027-01-04T06:00:00.000Z',idempotencyKey:'example_key_123456'};
test('Reservation validates canonical request',()=>assert.equal(parseReservation(input).connector,'type2'));
for(const [label,change] of Object.entries({price:{price:1},driver:{driverId:input.vehicleId},key:{idempotencyKey:'short'},charger:{chargerId:{$ne:null}},duration:{endsAt:'2027-01-04T14:00:00.000Z'},date:{startsAt:'2027-02-30T04:30:00.000Z'}}))test('Reservation rejects '+label,()=>assert.throws(()=>parseReservation({...input,...change})));
test('Replay matches immutable request',()=>{const p=parseReservation(input);assert.ok(sameReservation(p,p));assert.ok(!sameReservation(p,{...p,connector:'ccs2'}));});
test('Reservation requires exact unique index',()=>{const key={chargerId:1,startsAt:1};assert.ok(hasUniqueIndex([{key,unique:true}],key));assert.ok(!hasUniqueIndex([{key}],key));assert.ok(!hasUniqueIndex([{key,unique:true,sparse:true}],key));assert.ok(!hasUniqueIndex([{key,unique:true,partialFilterExpression:{a:1}}],key));});
test('Idempotency requires correct partial unique index',()=>{const key={driverId:1,idempotencyKey:1};assert.ok(hasUniqueIndex([{key,unique:true,partialFilterExpression:{idempotencyKey:{$type:'string'}}}],key,true));assert.ok(!hasUniqueIndex([{key,unique:true}],key,true));});
