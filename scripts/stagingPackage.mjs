import {releaseRecord,hash} from './stagingHosting.mjs';
import {customer,admin,route} from './stagingRouting.mjs';

const json = value => Buffer.from(JSON.stringify(value,null,2)+'\n');
const maxEntries = 1024;
const maxBytes = 32*1024*1024;
function requireValue(ok) {
  if (!ok) throw new Error('Invalid private staging package');
}

// Only files already accepted by both the deployment and routing checks can enter a site.
export function packageEntries(revision,example,frontend,adminFiles) {
  requireValue(frontend instanceof Map && adminFiles instanceof Map &&
    frontend.size+adminFiles.size+2<=maxEntries);
  const record=releaseRecord(revision,example,frontend,adminFiles);
  const {plan}=record.manifest;
  const hosting={
    version:1, release:plan.release, access:plan.access, publish:false,
    tlsPort:plan.tlsPort, unknownHost:421, unknownPath:404,
    sites:plan.sites.map((site,i)=>({...site,profile:i===0?'customer':'admin'})),
    health:{...plan.upstream,forwardCredentials:false,followRedirects:false},
    cache:{html:'no-store',assets:'public, max-age=31536000, immutable'},
    indexing:false, pairedBuild:record.id
  };
  const files=new Map([
    ['control/hosting.json',json(hosting)],
    ['control/release.json',json(record)]
  ]);
  for (const [project,source] of [['frontend',frontend],['admin',adminFiles]]) {
    for (const [name,data] of source) {
      if (name.endsWith('.woff2')) {
        requireValue(Buffer.isBuffer(data) && data.length>=48 && data.length<=262144 &&
          data.toString('ascii',0,4)==='wOF2' && data.readUInt32BE(8)===data.length);
      }
    }
    for (const {path,bytes,sha256} of record.manifest[project].entries) {
      requireValue(path.length<=160 && /^(?:index\.html|favicon\.svg|assets\/(?:[A-Za-z0-9_-]+\.(?:js|css)|wh-jakarta-(?:latin|latin-ext|vietnamese)-[A-Za-z0-9_-]{8,}\.woff2))$/.test(path));
      const data=source.get(path);
      requireValue(data.length===bytes && hash(data)===sha256);
      files.set(project+'/dist/'+path,Buffer.from(data));
    }
  }
  requireValue(files.size===frontend.size+adminFiles.size+2);
  requireValue([...files.values()].reduce((total,b)=>total+b.length,0)<=maxBytes);
  return files;
}

export function inventoryRows(files) {
  return [...files].map(([path,data])=>({path,bytes:data.length,sha256:hash(data)}));
}

// Recheck actual archive entries, including the controls, against a fresh build inventory.
export function verifyContents(expected,actual) {
  requireValue(actual instanceof Map && actual.size===expected.size);
  for (const [name,bytes] of expected) {
    const received=actual.get(name);
    requireValue(Buffer.isBuffer(received) && received.equals(bytes));
  }
  const config=JSON.parse(actual.get('control/hosting.json'));
  const record=JSON.parse(actual.get('control/release.json'));
  requireValue(config.pairedBuild===record.id && record.id===hash(JSON.stringify(record.manifest)));
  requireValue(config.release==='HOLD' && config.publish===false && config.access==='private-network');
  for (const [i,host] of [customer,admin].entries()) {
    const site=config.sites[i];
    requireValue(site.root===record.manifest.plan.sites[i].root &&
      site.origin===record.manifest.plan.sites[i].origin &&
      actual.has(site.root+'/'+route(host,'GET','/')));
    for (const item of record.manifest[i===0?'frontend':'admin'].entries) {
      const path=item.path==='index.html'?'/':'/'+item.path;
      requireValue(route(host,'GET',path)===item.path && actual.has(site.root+'/'+item.path));
    }
    requireValue(route(host,'GET',config.health.path)==='health');
    for (const path of ['/control/hosting.json','/control/release.json','/api/v1/bookings','/api/v1/auth/login']) {
      requireValue(route(host,'GET',path)===null && route(host,'POST',path)===null);
    }
  }
  return record.id;
}
