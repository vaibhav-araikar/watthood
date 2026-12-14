import test from 'node:test';
import assert from 'node:assert/strict';
import {locationAllowed,privateLocation} from '../src/utils/bookingLocation.js';
const now=new Date('2026-12-14T10:00:00Z');
function fixture(){return {now,booking:{driverId:'d',hostId:'h',chargerId:'c',status:'confirmed',startsAt:new Date(+now+3600000),endsAt:new Date(+now+7200000)},driver:{_id:'d',role:'driver',accountStatus:'active',emailVerifiedAt:now},host:{_id:'h',userId:'o',status:'approved'},owner:{_id:'o',role:'verified_host',accountStatus:'active',emailVerifiedAt:now},charger:{_id:'c',hostId:'h',status:'approved',archivedAt:null,availabilityStatus:'available',locationVerified:true,locationVerifiedAt:now,locationConfirmedAt:now,confirmsSafeAccess:true,address:{addressLine1:'Synthetic',city:'Nagpur',state:'Maharashtra',postalCode:'440001',country:'India',secret:'hidden'},location:{type:'Point',coordinates:[79,21]},verificationEvidence:'hidden'}};}
test('Confirmed owner within disclosure window',()=>assert.equal(locationAllowed(fixture()),true));
test('In progress booking allowed during window',()=>{const f=fixture();f.booking.status='in_progress';assert.equal(locationAllowed(f),true);});
test('Non-confirmed statuses denied',()=>{for(const status of ['requested','cancelled','expired','rejected','completed','no_show']){const f=fixture();f.booking.status=status;assert.equal(locationAllowed(f),false);}});
test('Other driver denied',()=>{const f=fixture();f.driver._id='other';assert.equal(locationAllowed(f),false);});
test('Early and ended access denied',()=>{const f=fixture();assert.equal(locationAllowed({...f,now:new Date(+f.booking.startsAt-86400001)}),false);assert.equal(locationAllowed({...f,now:f.booking.endsAt}),false);});
test('Suspended parties and charger denied',()=>{for(const key of ['driver','owner','host','charger']){const f=fixture();f[key][['driver','owner'].includes(key)?'accountStatus':'status']='suspended';assert.equal(locationAllowed(f),false);}});
test('Unverified and stale location denied',()=>{const f=fixture();f.charger.locationVerified=false;assert.equal(locationAllowed(f),false);f.charger.locationVerified=true;f.charger.locationConfirmedAt=new Date(+now+1);assert.equal(locationAllowed(f),false);});
test('Offline and maintenance denied',()=>{for(const status of ['offline','maintenance']){const f=fixture();f.charger.availabilityStatus=status;assert.equal(locationAllowed(f),false);}});
test('Explicit private address allowlist',()=>{const result=privateLocation(fixture().charger);assert.deepEqual(Object.keys(result),['address','location']);assert.equal(Object.hasOwn(result.address,'secret'),false);assert.deepEqual(result.location.coordinates,[79,21]);});
test('Missing address or invalid coordinates rejected',()=>{const f=fixture();f.charger.location.coordinates=[181,21];assert.equal(privateLocation(f.charger),null);delete f.charger.address;assert.equal(privateLocation(f.charger),null);});
