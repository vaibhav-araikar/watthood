import mongoose from 'mongoose';
import { settingNames, settingsValues, changedValues, reasonCodes, versionLimit } from '../utils/platformSettings.js';

const { Schema } = mongoose;
const numeric = { type:Number,cast:false,required:true,validate:Number.isSafeInteger };
const values = new Schema(Object.fromEntries(settingNames.map(k => [k,{ ...numeric }])),
  { _id:false,strict:'throw' });
values.pre('validate',function () {
  settingsValues(this.toObject({ transform:false }));
});

const options = {
  strict:'throw',autoIndex:false,autoCreate:false,versionKey:false,
  toJSON:{ transform:() => ({}) }
};
const snapshot = new Schema({
  _id:{ type:String,required:true,enum:['operational'],cast:false },
  revision:{ ...numeric,min:0,max:versionLimit },
  values:{ type:values,required:true }
},{ ...options,collection:'platformSettings' });

function auditRecord(collection,fields) {
  const id = { type:Schema.Types.ObjectId,required:true,immutable:true };
  const schema = new Schema({
    adminId:{ ...id },sessionId:{ ...id },revision:{ ...numeric,min:0,max:versionLimit,immutable:true },...fields
  },{ ...options,collection,timestamps:{ updatedAt:false } });
  function reject() { throw new Error('Settings audit records are append-only'); }
  schema.pre('save',function () { if (!this.isNew) reject(); });
  schema.pre(['updateOne','updateMany','findOneAndUpdate','replaceOne','findOneAndReplace',
    'deleteOne','deleteMany','findOneAndDelete','bulkWrite','insertMany'],reject);
  schema.pre('deleteOne',{ document:true,query:false },reject);
  return schema;
}
const changes = auditRecord('platformSettingChanges',{
  requestId:{ type:String,required:true,cast:false,immutable:true,match:/^[0-9a-f]{32}$/,select:false },
  reason:{ type:String,required:true,cast:false,immutable:true,enum:reasonCodes },
  before:{ type:values,required:true,immutable:true },
  after:{ type:values,required:true,immutable:true }
});
changes.pre('validate',function () {
  if (this.revision < 1 || !this.before || !this.after || !Object.keys(changedValues(this.before,this.after)).length) {
    this.invalidate('revision','A new version must change at least one setting');
  }
});
changes.index({ revision:1 },{ unique:true,name:'settings_revision' });
changes.index({ adminId:1,requestId:1 },{ unique:true,name:'settings_request' });

const reads = auditRecord('testSettingsAccess',{});
reads.index({ adminId:1,createdAt:-1 },{ name:'settings_reader_time' });

export const PlatformSettings = mongoose.model('PlatformSettings',snapshot);
export const PlatformSettingChange = mongoose.model('PlatformSettingChange',changes);
export const SettingsAccess = mongoose.model('SettingsAccess',reads);
