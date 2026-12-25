// Private staging preflight. Only built-ins and the packaged startup policy are used.
import {createHash} from 'node:crypto';
import {closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync,
  readdirSync, realpathSync} from 'node:fs';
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
    // The offline CLI passes the real startup policy. Do not merge process.env or load dotenv.
    if (policy!==undefined) {
      const result=policy({NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:'5000',
        CORS_ORIGINS:customer+','+admin,ADMIN_ORIGIN:admin,MONGODB_DB_NAME:database,...values});
      requireValid(result.mode==='staging' && result.port===5000 && result.dbName===database);
    }
    return {release:'HOLD',checkOnly:true};
  } catch { throw new Error('Private staging check rejected'); }
}

const names=['host.json',...refs];
const posix=process.platform!=='win32';
const flags=constants.O_RDONLY | (posix ? constants.O_NOFOLLOW | constants.O_NONBLOCK : 0);
const metadata=['dev','ino','mode','uid','gid','size','nlink','ctimeNs','mtimeNs'];

function stable(a,b) {
  requireValid(metadata.every(key=>a[key]===b[key]));
}

function inspect(path,directory=false) {
  const entry=lstatSync(path,{bigint:true});
  requireValid(directory ? entry.isDirectory() :
    entry.isFile() && entry.nlink===1n && entry.size>0n && entry.size<=8192n);
  if (posix) {
    const permissions=Number(entry.mode & 0o7777n);
    requireValid(entry.uid===BigInt(process.geteuid()));
    requireValid(directory ? [0o500,0o700].includes(permissions) : [0o400,0o600].includes(permissions));
  }
  return entry;
}

function load(path,info,config) {
  // Use the checked descriptor for every read, including the one byte EOF probe.
  const fd=openSync(path,flags);
  const bytes=Buffer.alloc(Number(info.size)+1);
  try {
    stable(info,fstatSync(fd,{bigint:true}));
    let used=0;
    while (used<bytes.length) {
      const count=readSync(fd,bytes,used,bytes.length-used,null);
      if (!count) break;
      used+=count;
    }
    requireValid(used===bytes.length-1);
    stable(info,fstatSync(fd,{bigint:true}));
    // Preserve any BOM so that the host JSON and ASCII value checks reject it.
    const value=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,used));
    return config ? value : value.replace(/\r?\n$/,'');
  } finally {
    bytes.fill(0);
    closeSync(fd);
  }
}

// The managed directory must be stable for the full check. Return counts only.
export async function verifyHostCredentials(dir) {
  try {
    requireValid(typeof dir==='string' && isAbsolute(dir) && resolve(dir)===realpathSync(dir));
    const {startupPolicy}=await import('../backend/src/config/stagingPolicy.js');
    requireValid(typeof startupPolicy==='function');
    const plan=checkPlan(readFileSync(new URL('../backend/src/config/stagingIndexPlan.json',import.meta.url)));
    const folder=inspect(dir,true);
    const exactNames=()=>requireValid(isDeepStrictEqual(readdirSync(dir).sort(),names.slice().sort()));
    exactNames();
    const inputs=names.map(name=>{
      const path=join(dir,name);
      return {name,path,info:inspect(path)};
    });
    const files=Object.fromEntries(inputs.map(({name,path,info})=>[name,load(path,info,name==='host.json')]));
    for (const {path,info} of inputs) stable(info,inspect(path));
    exactNames();
    stable(folder,inspect(dir,true));
    requireValid(resolve(dir)===realpathSync(dir));
    const result=checkHost(files['host.json'],Object.fromEntries(refs.map(k=>[k,files[k]])),startupPolicy);
    return Object.freeze({...result,...plan});
  } catch {
    throw new Error('Private staging check rejected');
  }
}

function cleanInputEnvironment() {
  for (const [key,value] of Object.entries(process.env)) {
    if (/^NODE_ENV$/i.test(key)) requireValid(value==='production');
    requireValid(!/^(?:WATTHOOD_|MONGODB_|STAGING_|JWT_|OTP_|ADMIN_|BOOKING_|CHARGING_|PAYMENT_|GMAIL_|RESEND_)/i.test(key));
    requireValid(!/^(?:CORS_ORIGINS|PORT|NODE_OPTIONS|NODE_PATH|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|EMAIL_TEST_TO)$/i.test(key));
    requireValid(!/_(?:TEST_ENABLED|DELIVERY_MODE)$/i.test(key));
  }
}

if (import.meta.main) {
  try {
    requireValid(process.argv.length===2);
    cleanInputEnvironment();
    await verifyHostCredentials(process.env.CREDENTIALS_DIRECTORY);
    console.log('PASS: offline host inputs and pinned plan 23/52. RELEASE HOLD.');
  } catch {
    console.error('FAIL: offline host check rejected. RELEASE HOLD.');
    process.exitCode=1;
  }
}
