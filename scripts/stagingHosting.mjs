import {createHash,randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile} from 'node:fs/promises';
import {startupPolicy} from '../backend/src/config/stagingPolicy.js';
import {HEALTH_ROUTE} from '../shared/index.js';
import {checkBundle} from './deploymentPreflight.mjs';
import {admin,customer,route} from './stagingRouting.mjs';

function demand(ok,field) {
  if (!ok) throw new Error('Invalid hosting plan: '+field);
}
function exact(value,names) {
  demand(value && Object.getPrototypeOf(value)===Object.prototype &&
    isDeepStrictEqual(Object.keys(value).sort(),names.slice().sort()),'object fields');
}
export async function readExample() {
  const raw=await readFile(new URL('./stagingHosting.example.json',import.meta.url),'utf8');
  try { return JSON.parse(raw); }
  catch { throw new Error('Invalid hosting JSON'); }
}

// This plan only accepts reserved example names. No hostname or secret is resolved.
export function hostingPlan(value) {
  exact(value,['version','mode','customer','admin','access','tlsPort','backend','database',
    'runtimeReferences','rollback','publish']);
  demand(value.version===1 && value.mode==='private-rehearsal' && value.publish===false,'release hold');
  demand(value.access==='private-network' && value.tlsPort===443,'private HTTPS');
  const origin=/^https:\/\/[a-z][a-z0-9-]{0,30}\.stage\.example\.test$/;
  demand([value.customer,value.admin].every(s=>typeof s==='string' && origin.test(s)) &&
    value.customer!==value.admin,'example origins');
  const api=value.backend;
  exact(api,['address','port','method','path']);
  demand(api.address==='127.0.0.1' && Number.isInteger(api.port) && api.port>=1024 && api.port<=65535 &&
    api.method==='GET' && api.path===HEALTH_ROUTE,'loopback health');
  demand(isDeepStrictEqual(value.database,{name:'watthood_staging',tls:true,autoCreate:false,autoIndex:false}),
    'database isolation');
  demand(isDeepStrictEqual(value.runtimeReferences,
    ['STAGING_MONGODB_HOST','MONGODB_URI','JWT_ACCESS_SECRET','OTP_HASH_SECRET']),'runtime references');
  demand(value.rollback==='paired-static-builds','rollback');
  const env={NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:String(api.port),
    CORS_ORIGINS:[value.customer,value.admin].join(','),ADMIN_ORIGIN:value.admin,
    MONGODB_DB_NAME:value.database.name};
  // Exercise the actual startup validator with throwaway values. Never open a connection.
  const host='sample.stage.mongodb.net';
  const checked=startupPolicy({...env,STAGING_MONGODB_HOST:host,
    MONGODB_URI:'mongodb+srv://sample:'+randomBytes(20).toString('hex')+'@'+host+'/watthood_staging',
    JWT_ACCESS_SECRET:randomBytes(32).toString('hex'),OTP_HASH_SECRET:randomBytes(32).toString('hex')});
  demand(checked.mode==='staging' && checked.port===api.port && checked.dbName===value.database.name,'startup');
  for (const site of [customer,admin]) {
    demand(route(site,api.method,api.path)==='health' && route(site,'POST',api.path)===null,'health contract');
    for (const path of ['/api/v1/auth/login','/api/v1/admin/auth/login','/api/v1/bookings']) {
      demand(route(site,'GET',path)===null && route(site,'POST',path)===null,'closed API');
    }
  }
  return {release:'HOLD',access:value.access,tlsPort:443,env,
    sites:[{origin:value.customer,root:'frontend/dist'},{origin:value.admin,root:'admin/dist'}],
    upstream:{...api},runtimeReferences:[...value.runtimeReferences],rollback:value.rollback};
}

export const hash=data=>createHash('sha256').update(data).digest('hex');

// The two trees share a release ID. Hash the actual bytes, including all lazy chunks.
export function inventory(project,files) {
  demand(['frontend','admin'].includes(project) && files instanceof Map,'site');
  const host=project==='admin'?admin:customer;
  const entries=[];
  for (const path of [...files.keys()].sort()) {
    const bytes=files.get(path);
    demand(typeof path==='string' && (path==='index.html' || route(host,'GET','/'+path)===path) &&
      Buffer.isBuffer(bytes) && bytes.length>0,'asset');
    entries.push({path,bytes:bytes.length,sha256:hash(bytes)});
  }
  demand(new Set(entries.map(row=>row.path.toLowerCase())).size===entries.length,'asset collision');
  const mainBytes=checkBundle(project,files);
  return {mainBytes,entries};
}

export function releaseRecord(revision,plan,frontend,adminFiles) {
  demand(typeof revision==='string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision),'source revision');
  const manifest={revision,plan:hostingPlan(plan),frontend:inventory('frontend',frontend),admin:inventory('admin',adminFiles)};
  return {id:hash(JSON.stringify(manifest)),manifest};
}

if (import.meta.main) {
  try {
    if (process.argv.length!==2) throw new Error('Unsupported arguments');
    console.log(JSON.stringify(hostingPlan(await readExample()),null,2));
  } catch {
    console.error('FAIL: Check the offline hosting example. Arguments and apply mode are unsupported.');
    process.exitCode=1;
  }
}
