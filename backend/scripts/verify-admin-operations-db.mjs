import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/user.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import Admin from '../src/models/admin.model.js';
import AdminSession from '../src/models/adminSession.model.js';
import AdminAuditLog from '../src/models/adminAuditLog.model.js';
import {newAdminToken,hashAdminToken} from '../src/utils/adminSecurity.js';
import routes from '../src/routes/adminOperations.routes.js';
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
const dbName='wh_test_ops_'+randomUUID().replaceAll('-','').slice(0,16);
const oid=()=>new mongoose.Types.ObjectId();
let server,connected=false;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName); connected=true;
  process.env.ADMIN_AUTH_ENABLED='true';
  const now=new Date(),userId=oid(),hostId=oid();
  // Synthetic database fixtures bypass unrelated registration and charger validations.
  await User.collection.insertMany([{_id:userId,name:'Literal A.* user',email:'synthetic1@example.test',phone:'9000000001',role:'verified_host',accountStatus:'active',emailVerifiedAt:now,passwordHash:'never-return-this',createdAt:now},{_id:oid(),name:'Second user',email:'synthetic2@example.test',phone:'9000000002',role:'driver',accountStatus:'suspended',createdAt:now}]);
  await Host.collection.insertOne({_id:hostId,userId,displayName:'Test host',status:'approved',address:{city:'Nagpur',state:'Maharashtra',addressLine1:'private address'},createdAt:now});
  await Charger.collection.insertMany([{_id:oid(),hostId,name:'Test charger',status:'pending_review',archivedAt:null,powerKW:50,pricePerKWhPaise:1500,location:{type:'Point',coordinates:[0,0]},createdAt:now},{_id:oid(),hostId,name:'Archived charger',status:'draft',archivedAt:now,createdAt:now}]);
  const tokens={};
  for(const role of ['super_admin','support_admin','operations_admin','analyst']){
    const adminId=oid(),sessionId=oid(),token=newAdminToken(); tokens[role]=token;
    await Admin.collection.insertOne({_id:adminId,name:role,email:role+'@example.test',role,status:'active',passwordHash:'not-a-real-password-hash',createdAt:now});
    await AdminSession.collection.insertOne({_id:sessionId,adminId,tokenHash:hashAdminToken(token),revokedAt:null,expiresAt:new Date(Date.now()+600000)});
    await AdminAuditLog.collection.insertOne({_id:oid(),adminId,sessionId,action:'admin.login',createdAt:now});
  }
  const app=express();app.use('/api/v1/admin/operations',routes);app.use((err,req,res,next)=>res.status(500).json({success:false,message:'Test service error'}));
  server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.on('error',reject);});
  async function get(path,token,expected=200){const response=await fetch(`http://127.0.0.1:${server.address().port}/api/v1/admin/operations/${path}`,{headers:token?{Authorization:`Bearer ${token}`}:{}});assert.equal(response.status,expected,path);assert.equal(response.headers.get('cache-control'),'no-store');return response.json();}
  const t=tokens.super_admin;
  await get('users',null,401);await get('users','ordinary.jwt',401);await get('users',tokens.analyst,403);await get('chargers',tokens.support_admin,403);await get('overview',tokens.operations_admin,403);await get('hosts',tokens.support_admin);await get('overview',tokens.analyst);
  console.log('PASS: Authentication and role permissions');
  const {data:overview}=await get('overview',t);assert.equal(overview.users,2);assert.equal(overview.activeUsers,1);assert.equal(overview.activatedHosts,1);assert.equal(overview.chargers,1);assert.equal(overview.pendingChargers,1);
  const {data:users}=await get('users?limit=1&page=1',t);assert.equal(users.rows.length,1);assert.equal(users.total,2);assert.equal(users.pages,2);
  const {data:literal}=await get('users?q='+encodeURIComponent('A.*'),t);assert.equal(literal.total,1);assert.ok(!Object.hasOwn(literal.rows[0],'passwordHash'));
  await get('users?status=bogus',t,400);await get('users?limit=1000',t,400);await get('users?q=a&q=b',t,400);
  const {data:hosts}=await get('hosts',t);assert.equal(hosts.rows[0].address.city,'Nagpur');assert.ok(!Object.hasOwn(hosts.rows[0].address,'addressLine1'));
  const {data:chargers}=await get('chargers',t);assert.equal(chargers.total,1);assert.equal(chargers.rows[0].powerKW,50);assert.ok(!Object.hasOwn(chargers.rows[0],'location'));
  const {data:audit}=await get('audit?status=admin.login',t);assert.equal(audit.total,4);
  console.log('PASS: Live counts, pagination, literal search, projections, archive filtering and audit history');
  await AdminSession.updateOne({tokenHash:hashAdminToken(t)},{$set:{revokedAt:new Date()}});await get('overview',t,401);
  process.env.ADMIN_AUTH_ENABLED='false';await get('overview',tokens.analyst,404);
  console.log('PASS: Revoked sessions and disabled admin service');
  console.log('ALL ADMIN OPERATIONS DATABASE CHECKS PASSED');
} finally {
  try {if(server)await new Promise(resolve=>server.close(resolve));if(connected&&mongoose.connection.name===dbName){await mongoose.connection.dropDatabase();console.log('PASS: Temporary admin operations database removed');}}
  finally {await mongoose.disconnect();}
}
