import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkHost,checkPlan} from './stagingHost.mjs';
import {sourceName,reviewBytes,kitEntries,makeArchive,readBack,digest} from './stagingHostKit.mjs';

const data=p=>readFileSync(new URL('../'+p,import.meta.url));
const planPath='backend/src/config/stagingIndexPlan.json';
const plan=data(planPath);
const example=data('scripts/stagingHost.example.json').toString();
const origin=JSON.parse(example);
const hex=n=>randomBytes(n).toString('hex');
const host='sample.stage.mongodb.net';
const creds=()=>({STAGING_MONGODB_HOST:host,MONGODB_URI:'mongodb+srv://sample:'+hex(20)+'@'+host+'/watthood_staging',
  JWT_ACCESS_SECRET:hex(32),OTP_HASH_SECRET:hex(32)});
const reject=(delta)=>assert.throws(()=>checkHost(example,{...creds(),...delta}),/rejected/);
const rev='4'.repeat(40);
const middlewarePath='backend/src/middleware/upload.middleware.js';
const licensePath='backend/src/data/disposable_email_blocklist.LICENSE.txt';
const domainsPath='backend/src/data/disposable_email_blocklist.conf';
const controls=()=>new Map(['stagingHost.example.json','stagingHost.mjs','watthood-stage-check.service']
  .map(name=>['scripts/'+name,data('scripts/'+name)]));
function sources(){
  const pkg={dependencies:{'@watthood/shared':'file:../shared'}};
  const json=value=>Buffer.from(JSON.stringify(value));
  const files=new Map([
    [middlewarePath,Buffer.from('// fixture middleware\r\n')],
    [licensePath,Buffer.from('Sample license.\r\n')],[domainsPath,Buffer.from('test.example.invalid\n')],
    ['backend/package.json',json(pkg)],['backend/package-lock.json',json({packages:{'':pkg}})],
    ['shared/package.json',json({name:'@watthood/shared'})],[planPath,plan]
  ]);
  for(const path of ['backend/src/server.js','backend/src/app.js','backend/src/config/startup.js',
    'backend/src/config/stagingPolicy.js','backend/src/config/stagingHealth.js','backend/src/config/stagingIndexes.js',
    'shared/index.js','shared/index.d.ts','shared/design-tokens/theme.css'])files.set(path,Buffer.from('/* sample */'));
  return files;
}
const kit=(files=sources())=>kitEntries(rev,files,controls());

test('The fixed host example matches the committed Step 310 hosting example',()=>{
  assert.deepEqual(origin,JSON.parse(data('scripts/stagingHosting.example.json')));
  assert.deepEqual(checkHost(example,creds()),{release:'HOLD',checkOnly:true});
});
test('The policy receives only the pinned staging environment and four input values',()=>{
  const c=creds();
  let received;
  checkHost(example,c,env=>{
    received=env;
    return {mode:'staging',port:5000,dbName:'watthood_staging'};
  });
  assert.deepEqual(received,{...c,NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:'5000',
    CORS_ORIGINS:origin.customer+','+origin.admin,ADMIN_ORIGIN:origin.admin,MONGODB_DB_NAME:'watthood_staging'});
  for(const change of [{mode:'development'},{dbName:'test'},{port:5001}])
    assert.throws(()=>checkHost(example,c,()=>({mode:'staging',port:5000,dbName:'watthood_staging',...change})));
});
test('Malformed, duplicated, extended or overlong JSON never selects a different policy',()=>{
  for(const x of ['{',null,'null','[]',example.replace('{','{"publish":true,'),example+' '.repeat(9000),
    JSON.stringify({...origin,enableAuth:true})])assert.throws(()=>checkHost(x,creds()));
});
test('No public ingress, substitute TLS origin, release switch or rollback override',()=>{
  for(const v of [{access:'public'},{tlsPort:80},{publish:true},{admin:origin.customer},
     {customer:'https://unexpected.example.test'},{rollback:null},{runtimeReferences:[]}])
    assert.throws(()=>checkHost(JSON.stringify({...origin,...v}),creds()));
});
test('No new upstream routes, ports, methods or forwarding rules',()=>{
  for(const v of [{address:'0.0.0.0'},{path:'/api/v1/bookings'},{port:80},{method:'POST'},{forwardCredentials:true}])
    assert.throws(()=>checkHost(JSON.stringify({...origin,backend:{...origin.backend,...v}}),creds()));
});
test('Only TLS and the exact staging database without automatic schema operations',()=>{
  for(const v of [{name:'watthood_dev'},{tls:false},{autoIndex:true},{autoCreate:true}])
    assert.throws(()=>checkHost(JSON.stringify({...origin,database:{...origin.database,...v}}),creds()));
});
test('Credential list is exact and no inherited feature switches are accepted',()=>{
  const c=creds();
  for(const name of Object.keys(c)){
    const bad={...c};delete bad[name];
    assert.throws(()=>checkHost(example,bad));
  }
  reject({BOOKING_API_TEST_ENABLED:'true'});
  reject({WATTHOOD_STAGING_MIGRATION:'create-missing-collections'});
});
test('Different random values with exactly 32 bytes of hex are required',()=>{
  const value=hex(32);
  reject({JWT_ACCESS_SECRET:value,OTP_HASH_SECRET:value.toUpperCase()});
  for(const bad of ['0'.repeat(64),hex(31),hex(33),'z'.repeat(64),value+'\n',null])
    reject({JWT_ACCESS_SECRET:bad});
});
test('Reject a changed SRV target, ambiguous path or query override',()=>{
  const c=creds();
  for(const uri of [c.MONGODB_URI+'?tls=false',c.MONGODB_URI+'#x',c.MONGODB_URI.replace(host,host+'.invalid'),
    c.MONGODB_URI.replace('watthood_staging','watthood_dev'),c.MONGODB_URI.replace('+srv',''),
    c.MONGODB_URI.replace(host,host+':27017'),c.MONGODB_URI.replace(host,'user@'+host)])
    reject({MONGODB_URI:uri});
  reject({STAGING_MONGODB_HOST:'other.stage.mongodb.net'});
});
test('Invalid inputs and policy errors never echo supplied values',()=>{
  const marker=hex(24);
  assert.throws(()=>checkHost(example,creds(),()=>{throw new Error(marker)}),e=>!e.message.includes(marker));
  const cli=spawnSync(process.execPath,[fileURLToPath(new URL('stagingHost.mjs',import.meta.url)),marker],
    {env:{...process.env,JWT_ACCESS_SECRET:marker},encoding:'utf8',timeout:10000});
  assert.equal(cli.status,1);
  assert.equal(cli.stdout,'');
  assert.equal(cli.stderr.trim(),'FAIL: offline host check rejected. RELEASE HOLD.');
});
test('Pin all index bytes including ordered keys, allowing Windows line endings',()=>{
  assert.deepEqual(checkPlan(plan),{collections:23,indexes:52});
  assert.doesNotThrow(()=>checkPlan(Buffer.from(plan.toString().replace(/\r?\n/g,'\r\n'))));
  const changed=Buffer.from(plan);changed[12]^=1;
  assert.throws(()=>checkPlan(changed));
});
test('Only approved source paths enter the kit',()=>{
  for(const p of sources().keys())assert.equal(sourceName(p),true);
  for(const p of ['backend/.env','backend/src/.env.js','backend/src/.git/config.js','backend/src/../a.js',
    'backend/src/a\\b.js','backend/src/CON.js','shared/node_modules/x.js','shared/uploads/a.json',
    'shared/secrets.json','shared/dist/index.js','shared/private.key','admin/dist/a.js','frontend/index.html',
    'backend/src/'+('x'.repeat(190))+'.js','shared/a.js:more'])assert.equal(sourceName(p),false,p);
});
test('The exact upload module is source, upload directories and similar names remain excluded',()=>{
  assert.equal(sourceName(middlewarePath),true);
  for(const path of ['backend/src/upload/item.js','backend/src/uploads/item.json','shared/UPLOADS/item.js',
    'backend/src/middleware/upload.middleware.js/test.js','backend/src/middleware/upload.middleware.json',
    'backend/src/middleware/uploads.middleware.js','backend/src/middleware/UPLOAD.middleware.js',
    'backend/src/middleware/upload.js','backend/src/upload.middleware.js','shared/upload.middleware.js',
    'backend/src/middleware/../middleware/upload.middleware.js','backend/src/middleware/upload.middleware.js.bak']){
    assert.equal(sourceName(path),false,path);
    assert.throws(()=>kit(sources().set(path,Buffer.from('unexpected'))));
  }
});
test('The upload module must be present and still pass content and size checks',()=>{
  const f=sources(); f.delete(middlewarePath);
  assert.throws(()=>kit(f));
  for(const bad of [Buffer.from(' '),Buffer.from('binary\0text'),Buffer.from('-----BEGIN PRIVATE KEY-----'),
      Buffer.from('version https://git-lfs.github.com/spec/v1'),Buffer.alloc(4*1024*1024+1,65)])
    assert.throws(()=>kit(sources().set(middlewarePath,bad)));
});
test('The middleware retains exact committed bytes and a single digest in the private kit',()=>{
  const f=sources(),raw=f.get(middlewarePath),prepared=kit(f),bytes=makeArchive(prepared);
  const copy=readBack(bytes,prepared),inv=JSON.parse(copy.get('inventory.json'));
  assert.deepEqual(copy.get(middlewarePath),raw);
  assert.deepEqual(inv.entries.filter(e=>e.path===middlewarePath),[{path:middlewarePath,bytes:raw.length,sha256:digest(raw)}]);
  const position=bytes.indexOf(raw);
  assert.ok(position>=0);
  bytes[position]^=1;
  assert.throws(()=>readBack(bytes,prepared));
});
test('Only the two exact blocklist paths admit these extensions',()=>{
  for(const name of [licensePath,domainsPath]) {
    assert.equal(sourceName(name),true);
    for(const bad of [name.toUpperCase(),name+'.bak',name.replace('/data/','/temp/'),
        name.replace('backend/src','shared'),name.replace('/data/','/data/../data/')])
      assert.equal(sourceName(bad),false,bad);
  }
  for(const bad of ['backend/src/data/extra.conf','backend/src/data/extra.txt',
    'backend/src/data/disposable_email_blocklist.txt','backend/src/data/disposable_email_blocklist.license.txt',
    'backend/src/data/disposable_email_blocklist.conf.txt','shared/LICENSE.txt'])
    assert.throws(()=>kit(sources().set(bad,Buffer.from('unexpected'))));
});
test('Both blocklist members are required, nonempty and subject to the content filter',()=>{
  for(const path of [licensePath,domainsPath]){
    const incomplete=sources();incomplete.delete(path);
    assert.throws(()=>kit(incomplete));
    for(const bad of ['', '  \r\n', 'abc\0def', '-----BEGIN PRIVATE KEY-----',
      'JWT_ACCESS_SECRET = "'+hex(32)+'"', 'version https://git-lfs.github.com/spec/v1'])
      assert.throws(()=>kit(sources().set(path,Buffer.from(bad))));
  }
});
test('Blocklist and license retain exact original bytes, lengths and SHA-256 through ZIP readback',()=>{
  const f=sources();
  f.set(licensePath,Buffer.alloc(502,65));
  f.set(domainsPath,Buffer.alloc(161845,66));
  const prepared=kit(f),archive=makeArchive(prepared),copy=readBack(archive,prepared);
  const inventory=JSON.parse(copy.get('inventory.json'));
  for(const path of [licensePath,domainsPath]){
    const bytes=f.get(path);
    assert.deepEqual(copy.get(path),bytes);
    assert.deepEqual(inventory.entries.filter(e=>e.path===path),[{path,bytes:bytes.length,sha256:digest(bytes)}]);
    const changed=Buffer.from(archive),offset=changed.indexOf(bytes);
    assert.ok(offset>=0);
    changed[offset]^=1;
    assert.throws(()=>readBack(changed,prepared));
  }
});
test('Flag obvious embedded secrets, binary blobs and pointer files',()=>{
  for(const raw of ['MONGODB_URI="mongodb+srv://user:synthetic@host/test"','-----BEGIN PRIVATE KEY-----',
      'JWT_ACCESS_SECRET = "'+hex(32)+'"','\x00','version https://git-lfs.github.com/spec/v1'])
    assert.throws(()=>reviewBytes(Buffer.from(raw)));
  assert.doesNotThrow(()=>reviewBytes(Buffer.from('process.env.JWT_ACCESS_SECRET')));
});
test('Reject missing source, wrong lock metadata and case collisions',()=>{
  for(const path of ['backend/package-lock.json','backend/src/app.js','shared/index.js',planPath]){
    const f=sources();f.delete(path);assert.throws(()=>kit(f));
  }
  assert.throws(()=>kit(sources().set('backend/package.json',Buffer.from('{}'))));
  assert.throws(()=>kit(sources().set('backend/package-lock.json',Buffer.from('{}'))));
  assert.throws(()=>kit(sources().set('shared/INDEX.js',Buffer.from('x'))));
});
test('Revision, template set and member limits are enforced',()=>{
  assert.throws(()=>kitEntries('HEAD',sources(),controls()));
  const c=controls();c.delete('scripts/stagingHost.mjs');
  assert.throws(()=>kitEntries(rev,sources(),c));
  assert.throws(()=>kit(sources().set('shared/a.js',Buffer.alloc(4*1024*1024+1))));
  const large=sources();
  for(let i=0;i<1024;i++)large.set('shared/f'+i+'.js',Buffer.from('x'));
  assert.throws(()=>kit(large));
});
test('Inventory binds the revision, exact sizes, digests and release hold',()=>{
  const f=kit(),inv=JSON.parse(f.get('inventory.json'));
  assert.equal(inv.release,'HOLD');assert.equal(inv.revision,rev);
  assert.equal(inv.entries.length,f.size-1);
  for(const row of inv.entries){
    assert.equal(row.bytes,f.get(row.path).length);assert.equal(row.sha256,digest(f.get(row.path)));
  }
  assert.deepEqual(makeArchive(f),makeArchive(kit(new Map([...sources()].reverse()))));
});
test('Readback makes independent copies and detects altered content or archive structure',()=>{
  const f=kit(),zip=makeArchive(f),copy=readBack(zip,f);
  assert.deepEqual(copy,f);
  copy.get('shared/index.js')[0]^=1;
  assert.notDeepEqual(copy,f);
  for(const i of [0,6,28,31,150,zip.length-30,zip.length-1]){
    const bytes=Buffer.from(zip);bytes[i]^=1;assert.throws(()=>readBack(bytes,f));
  }
  assert.throws(()=>readBack(zip.subarray(0,-1),f));
  assert.throws(()=>readBack(Buffer.concat([zip,Buffer.alloc(1)]),f));
  assert.throws(()=>readBack(zip,kitEntries('7'.repeat(40),sources(),controls())));
});
test('The Linux template runs one offline check and has no install target',()=>{
  const unit=controls().get('scripts/watthood-stage-check.service').toString();
  const lines=unit.split(/\r?\n/);
  for(const option of ['PrivateNetwork=yes','Type=oneshot','ProtectSystem=strict','DynamicUser=yes',
     'RestrictAddressFamilies=AF_UNIX','NoNewPrivileges=yes'])assert.ok(lines.includes(option));
  assert.deepEqual(lines.filter(l=>l.startsWith('Exec')),['ExecStart=/usr/bin/node /opt/watthood/staging/scripts/stagingHost.mjs']);
  assert.deepEqual(lines.filter(l=>l.startsWith('LoadCredential=')).map(l=>l.split('=')[1].split(':')[0]),
    ['host.json',...origin.runtimeReferences]);
  assert.doesNotMatch(unit,/\[Install\]|^Environment|server\.js|Restart=/m);
});
