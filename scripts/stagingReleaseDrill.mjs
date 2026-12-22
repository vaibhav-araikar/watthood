// Two synthetic builds. There is no file-system selector, traffic switch or deployment adapter.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as equal} from 'node:util';
import {hash} from './stagingHosting.mjs';
import {packageEntries,verifyContents} from './stagingPackage.mjs';
import {privateSites} from './stagingPackageHttps.mjs';
import {route,customer,admin} from './stagingRouting.mjs';
import {checkPlan} from './stagingHost.mjs';
import {health} from './stagingMonitoringPolicy.mjs';
import {reply,start} from './stagingMonitoring.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url));
const example=JSON.parse(read('./stagingHosting.example.json'));
const schema=read('../backend/src/config/stagingIndexPlan.json');
const counts=checkPlan(schema);
const sources=['app.js','config/db.js','config/stagingHealth.js','config/stagingIndexes.js',
  'config/stagingPolicy.js','config/startup.js','middleware/error.middleware.js','server.js','utils/bookingApi.js'];
const digest=bytes=>hash(bytes.toString('utf8').replaceAll('\r\n','\n'));
const required=Object.freeze({
  sourceSet:'7e5b03b2e061c358a9e1a69b6ad72b10815f5e64425cf7839cfef0bdc101dbc1',
  indexPlan:'e64544221338b14da18f4178a0b2fbcb88034b382e9ba6d703f3fc359d4876aa',
  path:'/api/v1/health',backend:'off',atlas:'disconnected',migration:'none',
  databaseWrites:0,exclusive:true,privateOnly:true
});

function check(ok){if(!ok)throw new Error('Offline release check rejected');}
export function context(){
  const reviewed=sources.map(name=>[name,digest(read('../backend/src/'+name))]);
  return {...required,sourceSet:hash(JSON.stringify(reviewed)),indexPlan:digest(schema)};
}
function compatibility(value){
  check(equal(value,required) && equal(context(),required));
  check(example.rollback==='paired-static-builds' && example.publish===false &&
    example.backend.path===required.path && example.backend.method==='GET' &&
    example.database.autoIndex===false && example.database.autoCreate===false);
}

// Small clients exercise the existing bundle, routing, inventory and private-site code.
function site(adminSite,tag){
  const dir=adminSite?'admin':'customer';
  const entry='assets/index-'+tag+'.js';
  const lazy='assets/detail-'+tag+'.js';
  const html='<meta name="robots" content="noindex,nofollow"><title>'+dir+' '+tag+
    '</title><div id="root"></div><script type="module" src="/'+entry+'"></script>';
  const js=adminSite?'const api="/api/v1/admin/auth";':'const api={baseURL:"/api/v1"},routes=["/login","/discover"];';
  return new Map([['index.html',Buffer.from(html)],
    [entry,Buffer.from(js+'const detail=()=>import("./detail-'+tag+'.js");')],
    [lazy,Buffer.from('export default "'+dir+'-'+tag+'";')]]);
}
function build(tag){
  const revision=tag.repeat(5);
  const files=packageEntries(revision,example,site(false,tag),site(true,tag));
  return {revision,files,id:verifyContents(files,files)};
}

export function observations(){
  return {customer:reply(502),admin:reply(502)};
}
function smoke(sites,samples){
  check(samples && Object.keys(samples).length===2);
  for(const [name,host,files] of [['customer',customer,sites.frontend],['admin',admin,sites.adminFiles]]){
    check(health('static',samples[name],start).reason==='expected-offline');
    check(files.has(route(host,'GET','/')) && route(host,'GET',required.path)==='health');
    check(route(host,'POST',required.path)===null && route(host,'GET','/control/release.json')===null);
    for(const path of ['/api/v1/auth/login','/api/v1/admin/auth/login','/api/v1/bookings']){
      check(route(host,'GET',path)===null && route(host,'POST',path)===null);
    }
  }
  check(route(customer,'GET','/bookings')==='index.html' && route(admin,'GET','/bookings')===null);
}

export function rehearsal(){
  // Keep expected bytes independent of both mutable copies. Neither revision denotes a real commit.
  const refs={prior:build('11111111'),candidate:build('22222222')};
  const copies={prior:build('11111111'),candidate:build('22222222')};
  check(refs.prior.id!==refs.candidate.id);
  let selected='prior',generation=0,phase='initial';
  function snapshot(){
    return Object.freeze({selected,id:refs[selected].id,generation,phase,release:'HOLD',traffic:'closed'});
  }
  function verify(which){
    const ref=refs[which],pair=copies[which];
    check(ref.revision===pair.revision && ref.id===pair.id);
    check(verifyContents(ref.files,pair.files)===ref.id);
    const sites=privateSites(pair.files,ref.revision,example);
    check(sites.id===ref.id);
    return sites;
  }
  function select(which){
    selected=which;
    generation++;
    phase='pending-check';
    return snapshot();
  }
  function switchPair(expected,evidence){
    check(equal(expected,snapshot()) && selected==='prior' && phase==='initial');
    compatibility(evidence);
    verify('prior');
    verify('candidate');
    return select('candidate');
  }
  function inspect(expected,evidence,samples){
    check(equal(expected,snapshot()) && phase==='pending-check');
    try{
      compatibility(evidence);
      smoke(verify(selected),samples);
      phase='verified';
      return snapshot();
    }catch{
      phase='failed';
      throw new Error('Post-selection check failed. Access closed.');
    }
  }
  function rollback(expected,evidence){
    check(equal(expected,snapshot()) && selected==='candidate' && ['failed','verified'].includes(phase));
    compatibility(evidence);
    // Current bytes can be bad. Require a known selection and an intact, compatible prior pair.
    verify('prior');
    return select('prior');
  }
  return {copies,snapshot,switchPair,inspect,rollback};
}

export function exercise(){
  const evidence=context();
  const drill=rehearsal();
  const original=drill.snapshot();
  const selected=drill.switchPair(original,evidence);
  drill.copies.candidate.files.get('admin/dist/index.html')[0]^=1;
  try{drill.inspect(selected,evidence,observations());}catch{ /* Require the failed state. */ }
  check(drill.snapshot().phase==='failed');
  const restored=drill.rollback(drill.snapshot(),evidence);
  const final=drill.inspect(restored,evidence,observations());
  check(final.id===original.id && final.phase==='verified' && final.generation===2);
  return {restored:true,collections:counts.collections,indexes:counts.indexes,release:final.release,traffic:final.traffic};
}
