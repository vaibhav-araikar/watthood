import {bookingApiEnabled} from './bookingApi.js';
const bad=()=>{throw Object.assign(new Error('Invalid charging request'),{status:400});};
export function chargingApiEnabled(env, databaseName){return bookingApiEnabled(env,databaseName)&&env.CHARGING_API_TEST_ENABLED==='true'&&typeof env.CHARGING_AUTH_TEST_KEY==='string'&&/^[a-f0-9]{64}$/.test(env.CHARGING_AUTH_TEST_KEY);}
export function id(value){if(typeof value!=='string'||!/^[a-f0-9]{24}$/.test(value))bad();return value;}
export function revision(value){if(!Number.isSafeInteger(value)||value<0||value>=Number.MAX_SAFE_INTEGER)bad();return value;}
export function exact(body,fields){if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==fields.length||!fields.every(k=>Object.hasOwn(body,k)))bad();return body;}
export function headerInteger(value){if(typeof value!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(value))bad();return revision(Number(value));}
export function hex64(value){if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))bad();return value;}
export function decision(body){exact(body,['revision','digest','accepted']);if(typeof body.accepted!=='boolean')bad();return {revision:revision(body.revision),digest:hex64(body.digest),accepted:body.accepted};}
export function publicSession(row){return {id:String(row._id),bookingId:String(row.bookingId),status:row.status,revision:row.revision,checkedInAt:row.checkedInAt,startedAt:row.startedAt,endedAt:row.endedAt,powerKW:row.powerKW,pricePerKWhPaise:row.pricePerKWhPaise,energyConsumedWh:row.energyConsumedWh,electricityCostPaise:row.electricityCostPaise,platformFeePaise:row.platformFeePaise};}
