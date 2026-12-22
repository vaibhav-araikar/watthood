// Offline rehearsal. This file ships in the private kit and uses only Node built-ins.
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync, readdirSync, realpathSync} from 'node:fs';
import {isAbsolute, join, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

const refs = ['STAGING_MONGODB_HOST','MONGODB_URI','JWT_ACCESS_SECRET','OTP_HASH_SECRET'];
const database = 'watthood_staging';
const customer = 'https://app.stage.example.test';
const admin = 'https://admin.stage.example.test';
const example = {
  version:1, mode:'private-rehearsal', customer, admin, access:'private-network', tlsPort:443,
  backend:{address:'127.0.0.1',port:5000,method:'GET',path:'/api/v1/health'},
  database:{name:database,tls:true,autoCreate:false,autoIndex:false},
  runtimeReferences:refs, rollback:'paired-static-builds', publish:false
};
function requireValid(ok) {
  if (!ok) throw new Error('Private staging check rejected');
}
export function checkPlan(bytes) {
  requireValid(Buffer.isBuffer(bytes) && bytes.length<=512*1024);
  const text=bytes.toString('utf8').replaceAll('\r\n','\n');
  requireValid(createHash('sha256').update(text).digest('hex')===
    'e64544221338b14da18f4178a0b2fbcb88034b382e9ba6d703f3fc359d4876aa');
  const rows=Object.values(JSON.parse(text));
  requireValid(rows.length===23 && rows.every(Array.isArray) && rows.flat().length===52);
  return {collections:23,indexes:52};
}

// Compare the canonical JSON text as well as the parsed object. Duplicate keys cannot collapse silently.
export function checkHost(text,values,policy) {
  try {
    requireValid(typeof text==='string' && text.length<=8192);
    const config=JSON.parse(text);
    requireValid(isDeepStrictEqual(config,example) &&
      text.replace(/[ \r\n\t]/g,'')===JSON.stringify(example));
    requireValid(values && Object.getPrototypeOf(values)===Object.prototype &&
      isDeepStrictEqual(Object.keys(values).sort(),[...refs].sort()));
    for (const key of refs) {
      const v=values[key];
      requireValid(typeof v==='string' && v.length<=2048 && /^[!-~]+$/.test(v));
    }
    const {JWT_ACCESS_SECRET:jwt,OTP_HASH_SECRET:otp,STAGING_MONGODB_HOST:host,MONGODB_URI:uri}=values;
    for (const key of [jwt,otp]) {
      requireValid(/^[a-fA-F0-9]{64}$/.test(key) && !/^(.{1,16})\1+$/.test(key.toLowerCase()));
    }
    requireValid(jwt.toLowerCase()!==otp.toLowerCase());
    requireValid(host.length<=253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,4}mongodb\.net$/.test(host));
    // One conservative SRV form for this check. No flags, fallback hosts, redirects or connection attempt.
    const match=/^mongodb\+srv:\/\/([a-zA-Z0-9._~-]{1,128}):((?:[a-zA-Z0-9._~-]|%[0-9a-fA-F]{2}){1,512})@([a-z0-9.-]+)\/watthood_staging$/.exec(uri);
    requireValid(match && match[3]===host);
    const password=decodeURIComponent(match[2]);
    requireValid(!/[\x00-\x1f\x7f]/.test(password) &&
      ![jwt,otp].some(v=>password.toLowerCase()===v.toLowerCase()));
    // Used by the repository integration test only. No process.env merge or dotenv loading.
    if (policy!==undefined) {
      const result=policy({NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:'5000',
        CORS_ORIGINS:customer+','+admin,ADMIN_ORIGIN:admin,MONGODB_DB_NAME:database,...values});
      requireValid(result.mode==='staging' && result.port===5000 && result.dbName===database);
    }
    return {release:'HOLD',checkOnly:true};
  } catch { throw new Error('Private staging check rejected'); }
}

function checkDirectory(dir) {
  requireValid(typeof dir==='string' && isAbsolute(dir) && resolve(dir)===realpathSync(dir));
  const stat=lstatSync(dir);
  requireValid(stat.isDirectory() && !stat.isSymbolicLink());
  const names=['host.json',...refs];
  requireValid(isDeepStrictEqual(readdirSync(dir).sort(),names.slice().sort()));
  function load(name) {
    const path=join(dir,name), info=lstatSync(path);
    requireValid(info.isFile() && info.nlink===1 && info.size>0 && info.size<=8192);
    if (process.platform!=='win32') requireValid((info.mode & 0o077)===0);
    const bytes=readFileSync(path);
    requireValid(bytes.length===info.size);
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    return name==='host.json'?text:text.replace(/\r?\n$/,'');
  }
  checkHost(load('host.json'),Object.fromEntries(refs.map(name=>[name,load(name)])));
  checkPlan(readFileSync(new URL('../backend/src/config/stagingIndexPlan.json',import.meta.url)));
}

if (import.meta.main) {
  try {
    requireValid(process.argv.length===2);
    requireValid(!Object.keys(process.env).some(k=>
      /^(?:WATTHOOD_|MONGODB_|STAGING_|JWT_|OTP_|ADMIN_|BOOKING_|CHARGING_|PAYMENT_|CORS_ORIGINS$|PORT$|NODE_OPTIONS$)|_TEST_ENABLED$/i.test(k)));
    checkDirectory(process.env.CREDENTIALS_DIRECTORY);
    console.log('PASS: offline host inputs and pinned plan 23/52. RELEASE HOLD.');
  } catch {
    console.error('FAIL: offline host check rejected. RELEASE HOLD.');
    process.exitCode=1;
  }
}
