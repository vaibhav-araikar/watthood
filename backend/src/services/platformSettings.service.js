import mongoose from 'mongoose';
import { isDeepStrictEqual as equal } from 'node:util';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { validCaseId } from '../utils/disputeIntake.js';
import { PlatformSettingChange, SettingsAccess } from '../models/platformSettings.model.js';
import {
  SettingsError, requireSetting as check, settingsEnabled, settingsValues,
  settingDefaults, reasonCodes, versionLimit, changedValues, parseSettingsChange, applySettingsChange
} from '../utils/platformSettings.js';

async function requireStorage(db) {
  const catalog = await db.listCollections({}, { nameOnly:true }).toArray();
  const names = new Set(catalog.filter(r => r.type === 'collection').map(r => r.name));
  for (const name of ['platformSettings','platformSettingChanges','testSettingsAccess',
    'admins','adminSessions','testSettingsGrants']) check(names.has(name),503);
  for (const [collection,keys,unique] of [
    ['adminSessions',{ tokenHash:1 },true],
    ['platformSettingChanges',{ revision:1 },true],
    ['platformSettingChanges',{ adminId:1,requestId:1 },true],
    ['testSettingsAccess',{ adminId:1,createdAt:-1 },false]
  ]) {
    const indexes = await db.collection(collection).indexes();
    check(indexes.some(i => !!i.unique === unique && !i.sparse && !i.partialFilterExpression &&
      i.expireAfterSeconds === undefined && !i.collation && equal(Object.entries(i.key),Object.entries(keys))),503);
  }
}

// Check the entire small test history so an inconsistent snapshot never becomes a new baseline.
async function loadState(db,session) {
  const heads = await db.collection('platformSettings').find({}, { session }).limit(2).toArray();
  const current = heads[0];
  check(heads.length === 1 && current._id === 'operational' && Number.isSafeInteger(current.revision) &&
    current.revision >= 0 && current.revision <= versionLimit,503);
  const history = await db.collection('platformSettingChanges').find({}, { session })
    .sort({ revision:1 }).limit(versionLimit+1).toArray();
  check(history.length === current.revision,503);
  let previous = settingDefaults;
  for (const [index,entry] of history.entries()) {
    check(entry.revision === index+1 && equal(entry.before,previous) &&
      entry.adminId instanceof mongoose.Types.ObjectId && entry.sessionId instanceof mongoose.Types.ObjectId &&
      entry.createdAt instanceof Date && Number.isFinite(+entry.createdAt) && reasonCodes.includes(entry.reason) &&
      typeof entry.requestId === 'string' && /^[a-f0-9]{32}$/.test(entry.requestId),503);
    try { previous = settingsValues(entry.after); } catch { throw new SettingsError(503); }
    check(!equal(entry.before,previous),503);
  }
  check(equal(current.values,previous),503);
  return { current,history };
}

function receipt(entry) {
  return { revision:entry.revision,reason:entry.reason,changedAt:entry.createdAt.toISOString(),
    changes:changedValues(entry.before,entry.after) };
}

async function run(auth,mode,input) {
  const connection = mongoose.connection, db = connection.db;
  function gate() {
    check(db && connection.db === db && connection.readyState === 1 && settingsEnabled(process.env,db.databaseName),503);
  }
  gate();
  check(validCaseId(auth?.admin?.id) && validCaseId(auth?.sessionId),401);
  const adminId = new mongoose.Types.ObjectId(String(auth.admin.id));
  const sessionId = new mongoose.Types.ObjectId(String(auth.sessionId));
  const writing = mode === 'manage';
  try {
    await requireStorage(db);
    return await connection.transaction(async session => {
      gate();
      // Serialize against concurrent revocation. Do not trust role or permissions from the caller.
      async function lock(collection,filter,fields) {
        return db.collection(collection).findOneAndUpdate(filter,{ $inc:{ __v:1 } },{
          session,projection:fields,includeResultMetadata:false,returnDocument:'after'
        });
      }
      const login = await lock('adminSessions',{ _id:sessionId,adminId,revokedAt:null,expiresAt:{ $gt:new Date() } },
        { adminId:1,revokedAt:1,expiresAt:1 });
      check(login?.adminId instanceof mongoose.Types.ObjectId && login.adminId.equals(adminId) &&
        login.revokedAt === null && login.expiresAt instanceof Date && +login.expiresAt > Date.now(),401);
      const admin = await lock('admins',{ _id:adminId },{ status:1,role:1 });
      check(admin?.role === 'super_admin' && admin.status === 'active' &&
        hasAdminPermission(admin.role,'admin:access'),403);
      const grant = await lock('testSettingsGrants',{ _id:adminId },{ enabled:1,role:1,permission:1 });
      check(grant?.enabled === true && grant.role === admin.role &&
        ['settings:read','settings:manage'].includes(grant.permission),403);
      const canManage = grant.permission === 'settings:manage';
      check(!writing || canManage,403);
      const command = writing ? parseSettingsChange(input) : null;
      const { current,history } = await loadState(db,session);
      let result;
      if (!writing) {
        await SettingsAccess.create([{ adminId,sessionId,revision:current.revision }],{ session });
        result = { revision:current.revision,values:settingsValues(current.values),canManage,
          history:history.slice(-10).reverse().map(receipt) };
      } else {
        const existing = history.find(row => row.adminId.equals(adminId) && row.requestId === command.requestId);
        if (existing) {
          check(existing.revision === command.revision+1 && existing.reason === command.reason &&
            equal(command.changes,changedValues(existing.before,existing.after)),409);
          result = receipt(existing);
        } else {
          const next = applySettingsChange(current,command);
          const updated = await db.collection('platformSettings').updateOne(
            { _id:'operational',revision:current.revision },{ $set:next },{ session });
          check(updated.modifiedCount === 1,409);
          const [event] = await PlatformSettingChange.create([{
            adminId,sessionId,requestId:command.requestId,reason:command.reason,
            revision:next.revision,before:current.values,after:next.values
          }],{ session });
          result = receipt(event);
        }
      }
      check(+login.expiresAt > Date.now(),401);
      gate();
      return result;
    },{ readConcern:{ level:'snapshot' },writeConcern:{ w:'majority' } });
  } catch (error) {
    if (error instanceof SettingsError) throw error;
    throw new SettingsError(503);
  }
}

// Only call with a server-authenticated context. No HTTP routes are installed.
export const getTestPlatformSettings = auth => run(auth,'read');
export const changeTestPlatformSettings = (auth,input) => run(auth,'manage',input);
