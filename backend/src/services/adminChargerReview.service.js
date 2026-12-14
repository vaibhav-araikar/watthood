import mongoose from 'mongoose';
import { cancelBookingsForSuspension } from './bookingSafety.service.js';
import { BookingSafetyConflict } from '../utils/bookingSafety.js';
import Admin from '../models/admin.model.js';
import AdminSession from '../models/adminSession.model.js';
import AdminAuditLog from '../models/adminAuditLog.model.js';
import Charger from '../models/charger.model.js';
import Host from '../models/host.model.js';
import User from '../models/user.model.js';
import { EVIDENCE_TYPES, MAX_EVIDENCE_BYTES } from '../models/chargerEvidence.schema.js';
import { getChargerReadiness } from '../utils/chargerReadiness.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { nextReviewStatus, parseChargerReview } from '../utils/adminChargerReview.js';

export class ChargerReviewError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}
const filterFor = id => ({_id:id,archivedAt:null});
async function lockReviewer(auth,session) {
  const admin=await Admin.findOne({_id:auth.admin.id,status:'active'}).session(session).lean();
  if (!admin) throw new ChargerReviewError(401,'Administrator session unavailable');
  if (!hasAdminPermission(admin.role,'chargers:review')) throw new ChargerReviewError(403,'Charger review permission required');
  const a=await Admin.updateOne({_id:admin._id,status:'active',role:admin.role},{$inc:{__v:1}},{session});
  const s=await AdminSession.updateOne({_id:auth.sessionId,adminId:admin._id,revokedAt:null,expiresAt:{$gt:new Date()}},{$inc:{__v:1}},{session});
  if(a.modifiedCount!==1||s.modifiedCount!==1)throw new ChargerReviewError(401,'Administrator session unavailable');
  return admin;
}
function requireRevision(charger, revision) {
  if (!charger) throw new ChargerReviewError(404,'Charger not found');
  if (!charger.updatedAt || charger.updatedAt.getTime()!==revision.getTime()) throw new ChargerReviewError(409,'Charger changed. Reload review before continuing.');
}
// Full private review data is restricted to reviewers; binary evidence is never serialized here.
export async function getAdminChargerReview(id) {
  const doc=await Charger.findOne(filterFor(id)).select('+verificationEvidence');
  if(!doc)throw new ChargerReviewError(404,'Charger not found');
  const charger=doc.toObject();
  const fields=['_id','hostId','name','description','chargingType','connectorTypes','powerKW','pricePerKWhPaise','address','location','locationSource','locationConfirmedAt','locationVerified','locationVerifiedAt','configuration','landmark','accessInstructions','confirmsSafeAccess','status','availabilityStatus','submittedAt','reviewedAt','reviewNotes','updatedAt'];
  const details=Object.fromEntries(fields.map(key=>[key,charger[key]??null]));
  const host=await Host.findById(charger.hostId).select('displayName status userId propertyAuthorization declarations').lean();
  const owner=host?await User.findById(host.userId).select('role accountStatus emailVerifiedAt').lean():null;
  return {charger:details,host:host?{displayName:host.displayName,status:host.status,propertyAuthorization:host.propertyAuthorization,declarations:host.declarations}:null,ownerEligible:Boolean(owner?.role==='verified_host'&&owner.accountStatus==='active'&&owner.emailVerifiedAt&&host.status==='approved'),readiness:getChargerReadiness(charger),evidence:EVIDENCE_TYPES.map(type=>({type,uploaded:Boolean(charger.verificationEvidence?.[type]?.image),uploadedAt:charger.verificationEvidence?.[type]?.uploadedAt??null}))};
}
// Retrieve a single bounded private photograph; bind the request to the reviewed revision.
export async function getAdminReviewEvidence(auth,id,type,revision) {
  if(!EVIDENCE_TYPES.includes(type))throw new ChargerReviewError(400,'Invalid evidence type');
  return mongoose.connection.transaction(async session=>{
    const admin=await lockReviewer(auth,session);
    const doc=await Charger.findOne(filterFor(id)).select('+verificationEvidence').session(session);
    requireRevision(doc,revision);
    const photo=doc.verificationEvidence?.[type];
    if(!photo?.image||photo.contentType!=='image/webp'||photo.image.length<1||photo.image.length>MAX_EVIDENCE_BYTES)throw new ChargerReviewError(404,'Evidence photograph unavailable');
    await AdminAuditLog.create([{adminId:admin._id,sessionId:auth.sessionId,action:'charger.evidence_view',targetId:doc._id,targetType:'charger',reason:`Viewed ${type} evidence`,evidenceType:type,chargerRevision:revision}],{session});
    return Buffer.from(photo.image);
  });
}
// Review and audit record commit together; no review activates availability or bookings.
export async function reviewCharger(auth,change) {
  return mongoose.connection.transaction(async session=>{
    const admin=await lockReviewer(auth,session);
    const doc=await Charger.findOne(filterFor(change.id)).select('+verificationEvidence').session(session);
    requireRevision(doc,change.expectedUpdatedAt);
    const charger=doc.toObject();
    const nextStatus=nextReviewStatus(charger.status,charger.availabilityStatus,change.action);
    if(!nextStatus)throw new ChargerReviewError(409,'Review action unavailable for the current charger state');
    if(change.action==='approve') {
      // Revalidate all attestations at the service boundary as well as the route.
      if(!parseChargerReview(change.id,{action:change.action,reason:change.reason,expectedUpdatedAt:change.expectedUpdatedAt.toISOString(),verification:change.verification}))throw new ChargerReviewError(400,'Independent verification documentation required');
      if(!getChargerReadiness(charger).ready||!(charger.submittedAt instanceof Date))throw new ChargerReviewError(409,'Charger is missing required configuration, location or evidence');
      const retrieved=await AdminAuditLog.distinct('evidenceType',{adminId:admin._id,sessionId:auth.sessionId,action:'charger.evidence_view',targetId:doc._id,chargerRevision:change.expectedUpdatedAt}).session(session);
      if(!EVIDENCE_TYPES.every(type=>retrieved.includes(type)))throw new ChargerReviewError(409,'Retrieve all five evidence photographs for this revision before approving');
    }
    if(['approve','reopen'].includes(change.action)) {
      const host=await Host.findOne({_id:charger.hostId,status:'approved'}).session(session).lean();
      if(!host||!Object.values(host.declarations??{}).length||!host.declarations?.hasPropertyPermission||!host.declarations?.acceptsSafetyRequirements||!host.declarations?.confirmsInformationAccuracy)throw new ChargerReviewError(409,'Host authorization or declarations are incomplete');
      // Serialize against owner suspension and host lifecycle updates.
      const owner=await User.updateOne({_id:host.userId,role:'verified_host',accountStatus:'active',emailVerifiedAt:{$type:'date'}},{$inc:{__v:1}},{session});
      const hostLock=await Host.updateOne({_id:host._id,status:'approved'},{$inc:{__v:1}},{session});
      if(owner.modifiedCount!==1||hostLock.modifiedCount!==1)throw new ChargerReviewError(409,'Host account is no longer eligible');
    }
    const now=new Date();
    const approved=nextStatus==='approved';
    const set={status:nextStatus,availabilityStatus:'offline',acceptInstantBookings:false,acceptScheduledBookings:false,locationVerified:approved,locationVerifiedAt:approved?now:null,reviewedAt:now,reviewedBy:admin._id,reviewNotes:change.reason};
    if(nextStatus==='draft')set.submittedAt=null;
    const updated=await Charger.findOneAndUpdate({...filterFor(change.id),status:charger.status,availabilityStatus:charger.availabilityStatus,updatedAt:change.expectedUpdatedAt},{$set:set,$inc:{__v:1}},{session,returnDocument:'after',runValidators:true}).select('_id status availabilityStatus locationVerified updatedAt').lean();
    if(!updated)throw new ChargerReviewError(409,'Charger changed. Reload review before continuing.');
    if (change.action==='suspend') {
      try {
        await cancelBookingsForSuspension({chargerId:charger._id,adminId:admin._id,session});
      } catch (error) {
        if (error instanceof BookingSafetyConflict) throw new ChargerReviewError(409, error.message);
        throw error;
      }
    }
    await AdminAuditLog.create([{adminId:admin._id,sessionId:auth.sessionId,action:`charger.${change.action}`,targetId:updated._id,targetType:'charger',reason:change.reason,previousStatus:charger.status,newStatus:nextStatus,...(approved?{verificationMethod:change.verification.method,verificationReference:change.verification.reference,verificationChecks:change.verification.checks}:{})}],{session});
    return updated;
  });
}
