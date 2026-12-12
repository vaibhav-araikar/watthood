import mongoose from 'mongoose';
import Admin from '../models/admin.model.js';
import AdminSession from '../models/adminSession.model.js';
import AdminAuditLog from '../models/adminAuditLog.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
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

export async function changeUserStatus(auth, change) {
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
    const hasHost=Boolean(await Host.exists({userId:user._id}).session(session));
    if (!canChangeUserStatus(user,hasHost,change.status)) throw new AdminStatusError(409,'Status change is unavailable. Host accounts and deletion-pending accounts require a separate lifecycle review.');
    // User writes serialize against concurrent login and host activation transactions.
    const updated=await User.findOneAndUpdate({_id:user._id,role:'driver',accountStatus:user.accountStatus,updatedAt:change.expectedUpdatedAt},{$set:{accountStatus:change.status},$inc:{__v:1}},{session,returnDocument:'after',runValidators:true}).select('_id accountStatus updatedAt').lean();
    if (!updated) throw new AdminStatusError(409,'User record changed. Refresh and review again.');
    // Revoke all existing user sessions and pending security challenges on both transitions.
    const revoked=await AuthSession.updateMany({userId:user._id,revokedAt:null},{$set:{revokedAt:now,revokeReason:'account_suspended'}},{session,runValidators:true});
    for (const model of [OtpChallenge,HostOtpChallenge,PasswordReset,EmailChangeChallenge]) {
      await model.updateMany({userId:user._id,consumedAt:null},{$set:{consumedAt:now}},{session});
    }
    await AdminAuditLog.create([{adminId:admin._id,sessionId:auth.sessionId,action:change.status==='suspended'?'user.suspend':'user.reactivate',targetId:user._id,reason:change.reason,previousStatus:user.accountStatus,newStatus:change.status}],{session});
    return { id:String(updated._id), accountStatus:updated.accountStatus, updatedAt:updated.updatedAt, revokedSessions:revoked.modifiedCount };
  });
}
