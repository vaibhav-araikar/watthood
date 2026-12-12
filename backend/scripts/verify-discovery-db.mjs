import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import User from '../src/models/user.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import AuthSession from '../src/models/authSession.model.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import routes from '../src/routes/discovery.routes.js';
import { errorHandler } from '../src/middleware/error.middleware.js';
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
const dbName='wh_test_discovery_'+randomUUID().replaceAll('-','').slice(0,16);
assert.ok(Buffer.byteLength(dbName,'utf8')<=38,'Temporary database name too long');
const oid=()=>new mongoose.Types.ObjectId();
let server, connected=false;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName); connected=true;
  process.env.JWT_ACCESS_SECRET=randomBytes(32).toString('hex');
  for(const model of [User,Host,Charger,AuthSession]) await model.createIndexes();
  const now=new Date(), driver=oid(), owner=oid(), host=oid(), session=oid(), good=oid(), second=oid();
  await User.collection.insertMany([{_id:driver,name:'Synthetic driver',email:'driver@example.test',phone:'9000000001',role:'driver',accountStatus:'active',emailVerifiedAt:now,passwordHash:'synthetic'},{_id:owner,name:'Synthetic owner',email:'owner@example.test',phone:'9000000002',role:'verified_host',accountStatus:'active',emailVerifiedAt:now,passwordHash:'synthetic'}]);
  await AuthSession.collection.insertOne({_id:session,userId:driver,refreshTokenHash:'synthetic',expiresAt:new Date(Date.now()+600000),revokedAt:null});
  await Host.collection.insertOne({_id:host,userId:owner,status:'approved'});
  const fixture={hostId:host,status:'approved',archivedAt:null,availabilityStatus:'available',locationVerified:true,locationVerifiedAt:now,locationConfirmedAt:now,confirmsSafeAccess:true,chargingType:'ac',connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:850,currency:'INR',address:{city:'Nagpur',addressLine1:'PRIVATE FIXTURE'},location:{type:'Point',coordinates:[79.081,21.141]},verificationEvidence:{private:'PRIVATE FIXTURE'}};
  await Charger.collection.insertMany([{...fixture,_id:good},{...fixture,_id:second,location:{type:'Point',coordinates:[79.084,21.144]}},{...fixture,_id:oid(),status:'suspended'},{...fixture,_id:oid(),availabilityStatus:'offline'},{...fixture,_id:oid(),locationVerified:false},{...fixture,_id:oid(),archivedAt:now},{...fixture,_id:oid(),location:{type:'Point',coordinates:[80,22]}}]);
  const app=express(); app.use('/api/v1/discovery',routes); app.use(errorHandler);
  server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.on('error',reject);});
  const base=`http://127.0.0.1:${server.address().port}/api/v1/discovery/`;
  const token=generateAccessToken(driver,true,session), unverified=generateAccessToken(driver,false,session);
  async function call(path,status=200,auth=token){const r=await fetch(base+path,{headers:auth?{Authorization:`Bearer ${auth}`}:{},signal:AbortSignal.timeout(20000)});const body=await r.json();assert.equal(r.status,status,`${path}: ${JSON.stringify(body)}`);assert.equal(r.headers.get('cache-control'),'no-store');return body;}
  const query='nearby?lat=21.14&lng=79.08&radiusKm=1'; const details=`chargers/${good}`;
  await call(query,401,''); await call(details,401,''); await call(query,403,unverified); await call(details,403,unverified); await call('chargers/bad',400); await call(`chargers/${oid()}`,404); await call(details+'?extra=1',400); await call(query+'&limit=0',400);
  const list=(await call(query)).data.chargers; assert.deepEqual(list.map(x=>x._id).sort(),[String(good),String(second)].sort()); assert.equal(list[0].distanceBandKm,list[1].distanceBandKm); assert.deepEqual(list[0].approximateLocation,list[1].approximateLocation);
  const d=(await call(details)).data.charger; assert.deepEqual(Object.keys(d).sort(),['_id','chargingType','connectorTypes','powerKW','pricePerKWhPaise','currency','availabilityStatus','city','approximateLocation','bookingEnabled'].sort()); assert.equal(d.bookingEnabled,false); assert.ok(!JSON.stringify(d).includes('PRIVATE FIXTURE'));
  for(const filter of ['connector=ccs2','chargingType=dc','minPowerKW=8','maxPricePaise=800']) assert.equal((await call(query+'&'+filter)).data.chargers.length,0);
  assert.equal((await call(query+'&limit=1')).data.chargers.length,1);
  await Charger.collection.updateOne({_id:good},{$set:{status:'suspended'}}); await call(details,404); assert.equal((await call(query)).data.chargers.length,1);
  await Charger.collection.updateOne({_id:good},{$set:{status:'approved'}});
  await Host.collection.updateOne({_id:host},{$set:{status:'suspended'}}); await call(details,404); assert.equal((await call(query)).data.chargers.length,0);
  await Host.collection.updateOne({_id:host},{$set:{status:'approved'}});
  await User.collection.updateOne({_id:owner},{$set:{accountStatus:'suspended'}}); await call(details,404); assert.equal((await call(query)).data.chargers.length,0);
  await AuthSession.collection.updateOne({_id:session},{$set:{revokedAt:now}}); await call(details,401); await call(query,401);
  console.log('ALL DISCOVERY DATABASE AND API CHECKS PASSED');
} finally {
  try { if(server) await new Promise(resolve=>server.close(resolve)); if(connected&&mongoose.connection.name===dbName&&dbName.startsWith('wh_test_discovery_')) { await mongoose.connection.dropDatabase(); console.log('PASS: Temporary discovery database removed'); } }
  finally { await mongoose.disconnect(); }
}
