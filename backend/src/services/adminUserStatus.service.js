import mongoose from 'mongoose';
import { cancelBookingsForSuspension } from './bookingSafety.service.js';
import { BookingSafetyConflict } from '../utils/bookingSafety.js';
import Admin from '../models/admin.model.js';
import AdminSession from '../models/adminSession.model.js';
import AdminAuditLog from '../models/adminAuditLog.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import { canChangeHostStatus, planHostSafety, chargerSafetyFields } from '../utils/adminHostSafety.js';
import AuthSession from '../models/authSession.model.js';
import OtpChallenge from '../models/otpChallenge.model.js';
import HostOtpChallenge from '../models/hostOtpChallenge.model.js';
import PasswordReset from '../models/passwordReset.model.js';
import EmailChangeChallenge from '../models/emailChangeChallenge.model.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { canChangeUserStatus } from '../utils/adminUserStatus.js';

export class AdminStatusError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}

export async function changeUserStatus(auth, change, {hostMode=false} = {}) {
  return mongoose.connection.transaction(async session => {
    const now = new Date();
    const admin = await Admin.findOne({_id:auth.admin.id,status:'active'}).session(session).lean();
    if (!admin) throw new AdminStatusError(401,'Administrator session unavailable');
    if (!hasAdminPermission(admin.role,'users:manage')) throw new AdminStatusError(403,'User management permission required');
    // Coordinate with admin logout and future admin role/status changes.
    const adminLock=await Admin.updateOne({_id:admin._id,status:'active',role:admin.role},{$inc:{__v:1}},{session});
    const sessionLock=await AdminSession.updateOne({_id:auth.sessionId,adminId:admin._id,revokedAt:null,expiresAt:{$gt:now}},{$inc:{__v:1}},{session});
    if (adminLock.modifiedCount!==1 || sessionLock.modifiedCount!==1) throw new AdminStatusError(401,'Administrator session unavailable');
    const user=await User.findById(change.id).select('role accountStatus updatedAt').session(session).lean();
    if (!user) throw new AdminStatusError(404,'User not found');
    if (!user.updatedAt || user.updatedAt.getTime()!==change.expectedUpdatedAt.getTime()) throw new AdminStatusError(409,'User record changed. Refresh and review again.');
    // The legacy driver-only route remains restricted; host actions use a dedicated route.
    const host=await Host.findOne({userId:user._id}).select('_id status').session(session).lean();
    if (hostMode ? !canChangeHostStatus(user,host,change.status) : !canChangeUserStatus(user,Boolean(host),change.status)) throw new AdminStatusError(409,'Status change is unavailable for this account lifecycle.');
    // User writes serialize against concurrent login and host activation transactions.
    const updated=await User.findOneAndUpdate({_id:user._id,role:user.role,accountStatus:user.accountStatus,updatedAt:change.expectedUpdatedAt},{$set:{accountStatus:change.status},$inc:{__v:1}},{session,returnDocument:'after',runValidators:true}).select('_id accountStatus updatedAt').lean();
    if (!updated) throw new AdminStatusError(409,'User record changed. Refresh and review again.');
    let affectedChargers=0;
    if(hostMode) {
      // Coordinate with approval transactions and bound the cascade. Do not restore old approvals.
      const lock=await Host.updateOne({_id:host._id,userId:user._id},{$inc:{__v:1}},{session});
      if(lock.modifiedCount!==1) throw new AdminStatusError(409,'Host record changed. Refresh and review again.');
      const chargers=await Charger.find({hostId:host._id,archivedAt:null}).select('_id status availabilityStatus updatedAt').limit(101).session(session).lean();
      const plan=planHostSafety(chargers,change.status);
      if(!plan) throw new AdminStatusError(409,'Host has occupied or inconsistent equipment, or exceeds the safe transaction limit. Resolve through operations first.');
      for(const charger of plan) {
        const reason=('Host account suspended: '+change.reason).slice(0,300);
        const result=await Charger.updateOne({_id:charger._id,hostId:host._id,archivedAt:null,status:'approved',availabilityStatus:charger.availabilityStatus,updatedAt:charger.updatedAt},{$set:chargerSafetyFields(reason,admin._id,now),$inc:{__v:1}},{session,runValidators:true});
        if(result.modifiedCount!==1) throw new AdminStatusError(409,'Charger changed. Refresh and review again.');
        await AdminAuditLog.create([{adminId:admin._id,sessionId:auth.sessionId,action:'charger.suspend',targetId:charger._id,targetType:'charger',reason,previousStatus:'approved',newStatus:'suspended'}],{session});
        affectedChargers++;
      }
    }
    if (change.status==='suspended') {
      try {
        await cancelBookingsForSuspension({driverId:user._id,hostId:hostMode?host._id:undefined,adminId:admin._id,session});
      } catch (error) {
        if (error instanceof BookingSafetyConflict) throw new AdminStatusError(409, error.message);
        throw error;
      }
    }
    // Revoke all existing user sessions and pending security challenges on both transitions.
    const revoked=await AuthSession.updateMany({userId:user._id,revokedAt:null},{$set:{revokedAt:now,revokeReason:'account_suspended'}},{session,runValidators:true});
    for (const model of [OtpChallenge,HostOtpChallenge,PasswordReset,EmailChangeChallenge]) {
      await model.updateMany({userId:user._id,consumedAt:null},{$set:{consumedAt:now}},{session});
    }
    await AdminAuditLog.create([{adminId:admin._id,sessionId:auth.sessionId,action:(hostMode?'host.':'user.')+(change.status==='suspended'?'suspend':'reactivate'),targetId:user._id,targetType:'user',reason:change.reason,previousStatus:user.accountStatus,newStatus:change.status}],{session});
    return { id:String(updated._id), accountStatus:updated.accountStatus, updatedAt:updated.updatedAt, revokedSessions:revoked.modifiedCount, affectedChargers };
  });
}
