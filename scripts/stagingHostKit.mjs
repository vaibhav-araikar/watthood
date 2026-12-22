// Step 313. Keep the verifier out of the runtime kit. Never run the backend or a migration.
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,
  symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,isAbsolute,join,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32} from 'node:zlib';
import {checkHost,checkPlan} from './stagingHost.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const templates=['scripts/stagingHost.example.json','scripts/stagingHost.mjs','scripts/watthood-stage-check.service'];
const patchScripts=[...templates,'scripts/stagingHostKit.mjs','scripts/stagingHost.test.mjs'];
const suites=['deploymentPreflight','stagingRouting','stagingBrowser','stagingHosting','stagingPackage','stagingPackageHttps'];
const helpers=['backend/scripts/plan-staging-indexes.mjs','backend/scripts/stagingFixture.mjs',
  'scripts/stagingHosting.example.json',...suites.flatMap(s=>['scripts/'+s+'.mjs','scripts/'+s+'.test.mjs'])];
const scopes=['backend/package.json','backend/package-lock.json','backend/src','shared'];
// Keep the email domain list and its license together. No general .txt or .conf rule.
const blocklistFiles=[
  'backend/src/data/disposable_email_blocklist.LICENSE.txt',
  'backend/src/data/disposable_email_blocklist.conf'
];
const planPath='backend/src/config/stagingIndexPlan.json';
// This tracked module implements upload handling. Keep upload directories and lookalikes blocked.
const middlewarePath='backend/src/middleware/upload.middleware.js';
const limit=32*1024*1024;
const revisionOK=s=>typeof s==='string' && /^[a-f0-9]{40}$/.test(s);
export const digest=b=>createHash('sha256').update(b).digest('hex');
function demand(ok) { if(!ok)throw new Error('Rejected private kit'); }
function json(data) {return Buffer.from(JSON.stringify(data,null,2)+'\n');}
function text(b) {return new TextDecoder('utf-8',{fatal:true}).decode(b);}

export function sourceName(p) {
  if(typeof p!=='string'||p.length>180)return false;
  if(scopes.slice(0,2).includes(p)||blocklistFiles.includes(p)||p===middlewarePath)return true;
  if(!/^(?:backend\/src|shared)\//.test(p)||!/[.](?:js|cjs|mjs|jsx|json|css|md|ts|tsx)$/.test(p))return false;
  return p.split('/').every(part=>/^[a-zA-Z0-9_@-][a-zA-Z0-9_.@-]*$/.test(part) &&
    !part.includes('..') && !part.endsWith('.') &&
    !/^(?:aux|con|prn|nul|com[1-9]|lpt[1-9]|node_modules|dist|coverage|uploads?|logs?|tmp|backups?|secrets?|credentials|id_rsa|private[-_]?key|local[-_]?data)(?:\.|$)/i.test(part));
}

// Limit diagnostics to fixed categories. Never echo the text of a caught exception.
class ReviewFlag extends Error {}
// Limited literal checks. Generic variable names and source references are not credentials.
export function reviewBytes(raw) {
  demand(Buffer.isBuffer(raw) && raw.length<=4*1024*1024);
  const s=text(raw);
  demand(!s.includes('\0') && !s.startsWith('version https://git-lfs.github.com/spec'));
  const disallowed=[
    /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
    /(?:mongodb(?:\+srv)?|https?|postgres(?:ql)?|redis):\/\/[^\s/"'`<>$]{1,600}@/i,
    /mongodb(?:\+srv)?:\/\/[a-z0-9.-]+\.mongodb\.net/i,
    /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:ghp_|github_pat_|sk_live_|rzp_live_)[\w-]{12,}/,
    /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/,
    /\b(?:JWT_ACCESS_SECRET|OTP_HASH_SECRET|ADMIN_TOTP_ENCRYPTION_KEY|MONGODB_URI|STAGING_MONGODB_HOST|API_KEY|clientSecret|privateKey|password)["']?\s*[:=]\s*["'`][^\r\n"'`$]{8,}["'`]/i,
    /[?&](?:X-Amz-Signature|X-Goog-Signature|access_token|sig)=[^\s"'&]{8,}/i
  ];
  const match=disallowed.findIndex(rule=>rule.test(s));
  if(match!==-1)throw new ReviewFlag(['key marker','URI user info','database address','key pattern',
    'token pattern','literal assignment','signed parameter'][match]);
}

export function kitEntries(revision,sources,controls) {
  demand(revisionOK(revision) && sources instanceof Map && controls instanceof Map &&
    controls.size===templates.length && sources.size+templates.length+1<=1024);
  const files=new Map(), seen=new Set(), rejected=[];
  let total=0;
  function add(path,data){
    demand(!seen.has(path.toLowerCase()));
    seen.add(path.toLowerCase());
    try { reviewBytes(data); }
    catch (error) {
      const reason=error instanceof ReviewFlag ? error.message : 'encoding, size, binary or LFS pointer';
      rejected.push({path,reason});
      return;
    }
    total+=data.length;
    demand(total<=limit);
    files.set(path,data);
  }
  for(const path of [...sources.keys()].sort()){
    demand(sourceName(path));
    add(path,sources.get(path));
  }
  for(const path of templates)add(path,controls.get(path));
  if(rejected.length){
    if(import.meta.main){
      for(const {path,reason} of rejected.slice(0,12))
        console.error('REVIEW: source content filter at '+path+' ('+reason+'). Inspect locally. Keep contents private.');
      if(rejected.length>12)console.error('Additional content checks rejected: '+(rejected.length-12));
    }
    throw new Error('Source filter rejected a member');
  }
  for(const path of [...blocklistFiles,middlewarePath]) {
    if(!files.get(path)?.length || !text(files.get(path)).trim()) {
      if(import.meta.main)console.error('REVIEW: missing or empty committed file '+path);
      demand(false);
    }
  }
  for(const path of ['backend/src/server.js','backend/src/app.js','backend/src/config/startup.js',
    'backend/src/config/stagingPolicy.js','backend/src/config/stagingHealth.js',
    'backend/src/config/stagingIndexes.js','shared/index.js']){
    if(!files.get(path)?.length){
      if(import.meta.main)console.error('REVIEW: missing required source '+path);
      demand(false);
    }
  }
  function metadata(path,valid){
    try {
      demand(valid(JSON.parse(text(files.get(path)))));
    } catch {
      if(import.meta.main)console.error('REVIEW: check JSON and @watthood/shared metadata in '+path);
      demand(false);
    }
  }
  metadata('shared/package.json',m=>m.name==='@watthood/shared');
  metadata('backend/package.json',m=>m.dependencies?.['@watthood/shared']==='file:../shared');
  metadata('backend/package-lock.json',m=>m.packages?.['']?.dependencies?.['@watthood/shared']==='file:../shared');
  let indexes;
  try {indexes=checkPlan(files.get(planPath));}
  catch {
    if(import.meta.main)console.error('REVIEW: check the pinned plan at '+planPath);
    demand(false);
  }
  const entries=[...files].map(([path,data])=>({path,bytes:data.length,sha256:digest(data)}));
  const inventory=json({version:1,revision,release:'HOLD',private:true,checkOnly:true,indexes,entries});
  demand(total+inventory.length<=limit);
  files.set('inventory.json',inventory);
  return files;
}

// Canonical ZIP32 STORE, one record per member. No compression, extras, data descriptors or links.
// The reader compares both the complete envelope and every payload with the trusted inputs.
export function makeArchive(files) {
  const chunks=[],directory=[];
  let offset=0;
  demand(files instanceof Map && files.size>0 && files.size<=1024);
  for(const [path,bytes] of files){
    demand((sourceName(path)||templates.includes(path)||path==='inventory.json') && Buffer.isBuffer(bytes));
    const name=Buffer.from(path),central=Buffer.alloc(46),local=Buffer.alloc(30);
    central.writeUInt32LE(0x02014b50,0);
    central.writeUInt16LE(20,4); central.writeUInt16LE(20,6);
    central.writeUInt16LE(33,14); // 1980-01-01
    central.writeUInt32LE(crc32(bytes),16);
    central.writeUInt32LE(bytes.length,20); central.writeUInt32LE(bytes.length,24);
    central.writeUInt16LE(name.length,28); central.writeUInt32LE(offset,42);
    local.writeUInt32LE(0x04034b50,0);
    central.copy(local,4,6,32);
    chunks.push(local,name,bytes);
    directory.push(central,name);
    offset+=local.length+name.length+bytes.length;
    demand(offset<=limit+256*1024);
  }
  const cd=Buffer.concat(directory),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(files.size,8);end.writeUInt16LE(files.size,10);
  end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...chunks,cd,end]);
}

export function readBack(blob,expected) {
  demand(Buffer.isBuffer(blob) && blob.length<=limit+512*1024 && blob.equals(makeArchive(expected)));
  const result=new Map();
  let pos=0;
  for(const [name,data] of expected){
    const length=blob.readUInt16LE(pos+26),size=blob.readUInt32LE(pos+18);
    const start=pos+30+length,end=start+size;
    demand(blob.readUInt32LE(pos)===0x04034b50 && blob.readUInt16LE(pos+28)===0 &&
      blob.toString('utf8',pos+30,start)===name && size===data.length && end<=blob.length);
    const payload=blob.subarray(start,end);
    demand(crc32(payload)===blob.readUInt32LE(pos+14) && data.equals(payload));
    result.set(name,Buffer.from(payload));
    pos=end;
  }
  demand(pos===blob.readUInt32LE(blob.length-6));
  const inventory=JSON.parse(text(result.get('inventory.json')));
  demand(inventory.release==='HOLD' && inventory.entries.length===result.size-1);
  for(const {path,bytes,sha256} of inventory.entries){
    const b=result.get(path);
    demand(b?.length===bytes && digest(b)===sha256);
  }
  return result;
}

const cleanEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>
  /^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(k)));
function git(root,args,input) {
  const result=spawnSync('git',['--no-pager','--no-optional-locks','--no-replace-objects',...args],{
    input,cwd:root,env:{...cleanEnv(),GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',
      GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0'},windowsHide:true,timeout:60000,maxBuffer:limit+8*1024*1024});
  demand(!result.error && result.status===0);
  return result.stdout;
}
function head(root){
  demand(!relative(root,realpathSync(text(git(root,['rev-parse','--show-toplevel'])).trimEnd())));
  const rev=text(git(root,['rev-parse','--verify','HEAD'])).trim();
  demand(revisionOK(rev));
  return rev;
}
function readCommit(root,revision){
  const rows=text(git(root,['ls-tree','-rzl','--full-tree',revision,'--',...scopes,...helpers])).split('\0').filter(Boolean);
  demand(rows.length>0 && rows.length<=1100);
  const list=[],sources=new Map(),extras=new Map(),unexpected=[];
  let total=0;
  for(const row of rows){
    const m=/^100(?:644|755) blob ([0-9a-f]{40})\s+(\d+)\t([^\r\n\t]+)$/.exec(row);
    demand(m);
    const [,id,size,path]=m;
    // Empty directory markers carry no source or runtime state.
    if (size==='0' && path.endsWith('/.gitkeep')) continue;
    if (!sourceName(path) && !helpers.includes(path)) {
      const safeLabel=/^[A-Za-z0-9._/-]{1,180}$/.test(path) ? path : '(nonstandard name)';
      unexpected.push(safeLabel);
      continue;
    }
    total+=Number(size);
    demand(Number(size)<=4*1024*1024 && total<=limit);
    list.push({id,size:Number(size),path});
  }
  if(unexpected.length){
    for(const label of unexpected.slice(0,12))console.error('REVIEW: unexpected tracked file '+label+'. Keep the source private.');
    if(unexpected.length>12)console.error('Additional rejected paths: '+(unexpected.length-12));
    demand(false);
  }
  const data=git(root,['cat-file','--batch'],list.map(x=>x.id+'\n').join(''));
  let p=0;
  for(const {path,id,size} of list){
    const end=data.indexOf(10,p);
    demand(end>=0 && data.toString('ascii',p,end)===id+' blob '+size && data[end+size+1]===10);
    const bytes=data.subarray(end+1,end+1+size);
    (helpers.includes(path)?extras:sources).set(path,bytes);
    p=end+size+2;
  }
  demand(p===data.length && helpers.every(p=>extras.has(p)));
  return {sources,extras};
}
function file(path){
  const st=lstatSync(path);
  demand(st.isFile() && st.size<=limit+512*1024);
  const bytes=readFileSync(path);
  demand(st.size===bytes.length);
  return bytes;
}
function candidate(){
  const result=new Map();
  for(const path of patchScripts){
    const raw=file(join(here,path.slice(8)));
    result.set(path,Buffer.from(text(raw).replaceAll('\r\n','\n')));
  }
  return result;
}
function writeNew(path,bytes){
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  writeFileSync(path,bytes,{flag:'wx',mode:0o600});
}
function runNode(cwd,args,env={}){
  const result=spawnSync(process.execPath,args,{cwd,env:{...cleanEnv(),NODE_ENV:'production',...env},
    encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});
  demand(!result.error && result.signal===null);
  return result;
}
function dummy(){
  const host='sample.stage.mongodb.net';
  const random=n=>randomBytes(n).toString('hex');
  return {STAGING_MONGODB_HOST:host,MONGODB_URI:'mongodb+srv://sample:'+random(20)+'@'+host+'/watthood_staging',
    JWT_ACCESS_SECRET:random(32),OTP_HASH_SECRET:random(32)};
}

// Run only inside the clean snapshot, with an ephemeral input. Never ask for operator secrets.
async function comparePolicy() {
  const {startupPolicy}=await import('../backend/src/config/stagingPolicy.js');
  const {hostingPlan,readExample}=await import('./stagingHosting.mjs');
  const example=await readExample();
  const plan=hostingPlan(example);
  const actual=text(file(join(here,'stagingHost.example.json')));
  demand(JSON.stringify(JSON.parse(actual))===JSON.stringify(example));
  checkHost(actual,dummy(),env=>{
    for(const [key,value] of Object.entries(plan.env))demand(env[key]===value);
    return startupPolicy(env);
  });
  console.log('PASS private policy');
}

function rehearseChecker(tree,dir) {
  const input=join(dir,'inputs');
  const data=dummy();
  const config=file(join(tree,templates[0]));
  for(const [name,value] of Object.entries(data))writeNew(join(input,name),value);
  const host=join(input,'host.json');
  writeNew(host,config);
  const run=()=>runNode(tree,[templates[1]],{CREDENTIALS_DIRECTORY:realpathSync(input)});
  const good=run();
  demand(good.status===0 && good.stdout.trim()==='PASS: offline host inputs and pinned plan 23/52. RELEASE HOLD.' && !good.stderr);
  const bad=()=>{
    const result=run();
    demand(result.status===1 && !result.stdout && result.stderr.trim()==='FAIL: offline host check rejected. RELEASE HOLD.');
  };
  writeFileSync(host,json({...JSON.parse(text(config)),publish:true}));
  bad();
  writeFileSync(host,config);
  writeFileSync(join(input,'OTP_HASH_SECRET'),data.JWT_ACCESS_SECRET);
  bad();
  writeFileSync(join(input,'OTP_HASH_SECRET'),data.OTP_HASH_SECRET);
  writeFileSync(join(input,'STAGING_MONGODB_HOST'),'other.stage.mongodb.net');
  bad();
  unlinkSync(join(input,'MONGODB_URI'));
  bad();
}

let phase='arguments';
function prepareInputs(root) {
  phase='committed input selection';
  const revision=head(root);
  const {sources,extras}=readCommit(root,revision);
  const patch=candidate();
  const controls=new Map(templates.map(path=>[path,patch.get(path)]));
  phase='source review, local dependency and pinned index plan';
  const expected=kitEntries(revision,sources,controls);
  return {revision,sources,extras,patch,expected};
}
async function verify(root) {
  const {revision,sources,extras,patch,expected}=prepareInputs(root);
  phase='temporary directory outside the project';
  const parent=realpathSync(tmpdir()), rel=relative(root,parent);
  demand(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep));
  const work=mkdtempSync(join(parent,'WH313-check-'));
  const tree=join(work,'repo');
  let output,success=false;
  try {
    phase='private source ZIP';
    output=mkdtempSync(join(parent,'WattHood-313-'));
    const name='WattHood-private-backend-'+revision.slice(0,12)+'.zip';
    const zip=join(output,name);
    const bytes=makeArchive(expected), hash=digest(bytes);
    writeNew(zip,bytes);
    writeNew(zip+'.sha256',hash+'  '+name+'\n');
    const copy=readBack(file(zip),expected);
    demand(digest(file(zip))===hash && text(file(zip+'.sha256'))===hash+'  '+name+'\n');
    for(const path of blocklistFiles)demand(copy.get(path).equals(sources.get(path)));
    console.log('PASS: committed blocklist and license verified in private ZIP (2/2).');
    demand(copy.get(middlewarePath).equals(sources.get(middlewarePath)));
    console.log('PASS: committed upload.middleware.js verified in private ZIP.');
    console.log('PASS: ZIP readback and SHA-256 inventory ('+copy.size+' members, including inventory.json).');

    // Only pre-approved map keys can select destinations. Caller-provided ZIPs are never accepted.
    for(const key of expected.keys())if(key!=='inventory.json')writeNew(join(tree,key),copy.get(key));
    phase='isolated host input checks';
    rehearseChecker(tree,work);
    console.log('PASS: packaged checker accepted synthetic inputs and rejected four invalid cases.');
    for(const [path,b] of extras)writeNew(join(tree,path),b);
    for(const [path,b] of patch)if(!templates.includes(path))writeNew(join(tree,path),b);

    phase='installed backend dependencies';
    const installed=join(root,'backend','node_modules');
    demand(lstatSync(installed).isDirectory() && !relative(installed,realpathSync(installed)));
    const link=join(tree,'backend','node_modules');
    symlinkSync(installed,link,process.platform==='win32'?'junction':'dir');
    try {
      phase='Step 310 hosting plan and repository startup policy';
      const contract=runNode(tree,['scripts/stagingHostKit.mjs','--contract']);
      demand(contract.status===0 && contract.stdout.trim()==='PASS private policy');
      console.log('PASS: repository hosting and startup policy accepted the isolated example.');
      phase='offline model plan (installed backend dependencies required)';
      const result=runNode(join(tree,'backend'),['scripts/plan-staging-indexes.mjs']);
      demand(result.status===0);
      const report=JSON.parse(result.stdout);
      demand(report.mode==='offline' && report.collections===23 && report.indexes===52);
      console.log('PASS: offline model plan matched 23 collections and 52 secondary indexes.');
      phase='deployment regression';
      const tests=[...suites,'stagingHost'].map(s=>'scripts/'+s+'.test.mjs');
      const suite=runNode(tree,['--test','--test-reporter=tap',...tests]);
      const stat=name=>Number(suite.stdout.match(new RegExp('^# '+name+' ([0-9]+)\\r?$','m'))?.[1]);
      const passed=stat('pass');
      const failures=['fail','skipped','cancelled','todo'].map(stat);
      if(suite.status!==0 || !(passed>0 && passed===stat('tests') && failures.every(n=>n===0))) {
        // Only return fixed test filenames. Never print test output or connection details.
        for(const path of tests) {
          const single=runNode(tree,['--test',path]);
          if(single.status!==0)console.error('REVIEW: '+path);
        }
        demand(false);
      }
      console.log('PASS: deployment-tool tests '+passed+'/'+passed+' across '+tests.length+' files.');
    } finally {
      // Unlink only the temporary junction, never its target.
      unlinkSync(link);
    }
    phase='final revision, template and archive checks';
    demand(head(root)===revision && digest(file(zip))===hash);
    for(const [path,b] of candidate())demand(patch.get(path).equals(b));
    phase='temporary checkout cleanup';
    rmSync(work,{recursive:true,force:true});
    demand(!existsSync(work));
    success=true;
    console.log('PASS: isolated checkout and temporary inputs removed.');
    console.log('Source revision: '+revision);
    console.log('Private kit (keep local): '+zip);
    console.log('SHA-256: '+hash);
    console.log('PASS: Step 313 offline host rehearsal. RELEASE ON HOLD.');
  } finally {
    if(!success) {
      // The snapshot may contain a dependency junction. Never recurse through an existing junction.
      const link=join(tree,'backend','node_modules');
      const stat=lstatSync(link,{throwIfNoEntry:false});
      if(stat?.isSymbolicLink())unlinkSync(link);
      rmSync(work,{recursive:true,force:true});
      if(output)rmSync(output,{recursive:true,force:true});
    }
  }
}
if(import.meta.main){
  try {
    const args=process.argv.slice(2);
    if(args.length===1 && args[0]==='--contract')await comparePolicy();
    else if(args.length===2 && args[0]==='--preflight'){
      const {sources}=prepareInputs(realpathSync(args[1]));
      console.log('PASS: read-only input checks ('+sources.size+' source files). No project files written by preflight.');
    }
    else {
      demand(args.length===0);
      await verify(realpathSync(dirname(here)));
    }
  } catch {
    console.error('FAIL: Step 313 at '+phase+'. Review local prerequisites and temporary folders. RELEASE HOLD.');
    process.exitCode=1;
  }
}
