import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/user.model.js';
import Host from '../src/models/host.model.js';
import AuthSession from '../src/models/authSession.model.js';
import OtpChallenge from '../src/models/otpChallenge.model.js';
import HostOtpChallenge from '../src/models/hostOtpChallenge.model.js';
import PasswordReset from '../src/models/passwordReset.model.js';
import EmailChangeChallenge from '../src/models/emailChangeChallenge.model.js';
import Admin from '../src/models/admin.model.js';
import AdminSession from '../src/models/adminSession.model.js';
import AdminAuditLog from '../src/models/adminAuditLog.model.js';
import {newAdminToken,hashAdminToken} from '../src/utils/adminSecurity.js';
import routes from '../src/routes/adminOperations.routes.js';
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
const dbName='wh_test_usr_'+randomUUID().replaceAll('-','').slice(0,16);
const oid=()=>new mongoose.Types.ObjectId();
let server,connected=false;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName);connected=true;
  process.env.ADMIN_AUTH_ENABLED='true';process.env.ADMIN_ORIGIN='http://localhost:5174';
  const now=new Date(Date.now()-60000),expiresAt=new Date(Date.now()+600000),userId=oid(),hostUser=oid(),draftHostUser=oid();
  // Synthetic fixtures intentionally bypass unrelated registration validation.
  await User.collection.insertMany([userId,hostUser,draftHostUser].map((_id,i)=>({_id,name:'Test user '+i,email:`test${i}@example.test`,phone:'900000000'+i,passwordHash:'synthetic',accountStatus:'active',role:i===1?'verified_host':'driver',updatedAt:now,createdAt:now})));
  await Host.collection.insertOne({_id:oid(),userId:draftHostUser,status:'draft',displayName:'Draft host'});
  const activeSession=oid(),otherSession=oid();
  await AuthSession.collection.insertMany([{_id:activeSession,userId,refreshTokenHash:'fixture-a',revokedAt:null,expiresAt},{_id:otherSession,userId:hostUser,refreshTokenHash:'fixture-b',revokedAt:null,expiresAt}]);
  const challenges=[OtpChallenge,HostOtpChallenge,PasswordReset,EmailChangeChallenge];
  for (const model of challenges) await model.collection.insertOne({_id:oid(),userId,consumedAt:null,expiresAt});
  const tokens={};
  for(const role of ['super_admin','support_admin']){
    const adminId=oid(),token=newAdminToken();tokens[role]=token;
    await Admin.collection.insertOne({_id:adminId,name:role,email:role+'@example.test',role,status:'active'});
    await AdminSession.collection.insertOne({_id:oid(),adminId,tokenHash:hashAdminToken(token),revokedAt:null,expiresAt});
  }
  const app=express();app.use(express.json());app.use('/api/v1/admin/operations',routes);app.use((err,req,res,next)=>{console.error('Test server error:',err.name,err.message);res.status(500).json({success:false,message:'Test service error'});});
  server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.on('error',reject);});
  const base=`http://127.0.0.1:${server.address().port}/api/v1/admin/operations/`;
  const t=tokens.super_admin;
  const change={status:'suspended',reason:'Synthetic account status review',expectedUpdatedAt:now.toISOString()};
  async function patch(id,body,token=t,origin=process.env.ADMIN_ORIGIN){return fetch(base+'users/'+id+'/status',{method:'PATCH',headers:{Authorization:`Bearer ${token}`,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});}
  async function expect(id,body,status,token,origin){const res=await patch(id,body,token,origin);assert.equal(res.status,status,`Expected ${status}, got ${res.status}: ${await res.clone().text()}`);return res.json();}
  await expect(userId,change,401,'ordinary.jwt');await expect(userId,change,403,tokens.support_admin);await expect(userId,change,403,t,'http://untrusted.test');
  await expect(userId,{...change,role:'verified_host'},400);await expect(oid(),change,404);await expect(hostUser,change,409);await expect(draftHostUser,change,409);
  console.log('PASS: Permission, origin, strict validation and host lifecycle protection');
  const results=await Promise.all([patch(userId,change),patch(userId,change)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await User.findById(userId).lean()).accountStatus,'suspended');
  assert.ok((await AuthSession.findById(activeSession).lean()).revokedAt);
  assert.equal((await AuthSession.findById(otherSession).lean()).revokedAt,null);
  for(const model of challenges)assert.ok((await model.findOne({userId}).lean()).consumedAt);
  assert.equal(await AdminAuditLog.countDocuments({action:'user.suspend',targetId:userId}),1);
  await expect(userId,change,409);
  const user=await User.findById(userId).lean();
  const result=await expect(userId,{...change,status:'active',expectedUpdatedAt:user.updatedAt.toISOString()},200);
  assert.equal(result.data.accountStatus,'active');assert.ok((await AuthSession.findById(activeSession).lean()).revokedAt);
  assert.equal(await AdminAuditLog.countDocuments({action:'user.reactivate',targetId:userId}),1);
  const audit=await fetch(base+'audit?status=user.suspend',{headers:{Authorization:`Bearer ${t}`}});assert.equal(audit.status,200);assert.equal((await audit.json()).data.rows[0].reason,change.reason);
  console.log('PASS: Concurrent status changes, stale revision, session revocation, challenge invalidation, reactivation and audit history');
  console.log('ALL ADMIN USER STATUS DATABASE CHECKS PASSED');
} finally {
  try {if(server)await new Promise(resolve=>server.close(resolve));if(connected&&mongoose.connection.name===dbName){await mongoose.connection.dropDatabase();console.log('PASS: Temporary user-status database removed');}}
  finally {await mongoose.disconnect();}
}
