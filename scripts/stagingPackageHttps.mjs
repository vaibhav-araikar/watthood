import {readFile,readdir,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {routingHosts} from './stagingRouting.mjs';
import {packageEntries,verifyContents} from './stagingPackage.mjs';

function requirePackage(ok) {
  if (!ok) throw new Error('Package validation failed');
}

// Names are data only. The archive reader writes a numbered stream per approved member.
export async function readMembers(folder) {
  const names=JSON.parse(await readFile(join(folder,'members.json'),'utf8'));
  requirePackage(Array.isArray(names) && names.length>=6 && names.length<=1024);
  requirePackage((await readdir(folder)).length===names.length+1);
  const files=new Map(), seen=new Set();
  let size=0;
  for (const [index,name] of names.entries()) {
    requirePackage(typeof name==='string' && name.length<=180 && !seen.has(name.toLowerCase()));
    seen.add(name.toLowerCase());
    const file=join(folder,index+'.bin');
    const stat=await lstat(file);
    requirePackage(stat.isFile() && stat.size>0 && (size+=stat.size)<=33554432);
    const data=await readFile(file);
    requirePackage(data.length===stat.size);
    files.set(name,data);
  }
  return files;
}

export function privateSites(files,revision,example) {
  const roots=['frontend/dist/','admin/dist/'];
  const sites=[new Map(),new Map()];
  requirePackage(files instanceof Map && files.size<=1024);
  for (const [name,data] of files) {
    requirePackage(typeof name==='string' && Buffer.isBuffer(data));
    if (name==='control/release.json' || name==='control/hosting.json') continue;
    const index=roots.findIndex(root=>name.startsWith(root));
    requirePackage(index>=0);
    const key=name.slice(roots[index].length);
    requirePackage(key.length<=160 && !sites[index].has(key));
    sites[index].set(key,Buffer.from(data));
  }
  // Recompute both controls from the pinned local plan and the actual member bytes.
  const expected=packageEntries(revision,example,...sites);
  const id=verifyContents(expected,files);
  const config=JSON.parse(files.get('control/hosting.json'));
  const hosts=routingHosts('package');
  requirePackage(config.sites.every((site,i)=>site.origin==='https://'+hosts[i] && site.root+'/'===roots[i]));
  requirePackage(!sites[0].get('index.html').equals(sites[1].get('index.html')));
  return {id,frontend:sites[0],adminFiles:sites[1]};
}
