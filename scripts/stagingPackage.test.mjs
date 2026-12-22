import test from 'node:test';
import assert from 'node:assert/strict';
import {readExample,hash} from './stagingHosting.mjs';
import {inventoryRows,packageEntries,verifyContents} from './stagingPackage.mjs';

const plan=await readExample();
const rev='1'.repeat(40);
const asset='assets/index-12345678.js';
function site(admin=false) {
  const js=admin?'fetch("/api/v1/admin/auth/login")':'const api={baseURL:"/api/v1"},routes=["/login","/discover"]';
  return new Map([
    ['index.html',Buffer.from('<meta name="robots" content="noindex,nofollow"><div id="root"></div><script src="/'+asset+'"></script>')],
    [asset,Buffer.from(js)],['assets/lazy-12345678.js',Buffer.from('export default 1')]
  ]);
}
const make=()=>packageEntries(rev,plan,site(),site(true));
const expected=make();
const read=name=>JSON.parse(expected.get('control/'+name+'.json'));
test('Keep customer and admin builds separate even for identical asset names',()=>{
  assert.equal(verifyContents(expected,make()),read('release').id);
  assert.notDeepEqual(expected.get('frontend/dist/'+asset),expected.get('admin/dist/'+asset));
  assert.equal(expected.size,8);
});
test('Use only private example hosts and a credential-free health request',()=>{
  const hosting=read('hosting');
  assert.equal(hosting.release,'HOLD');
  assert.equal(hosting.publish,false);
  assert.equal(hosting.access,'private-network');
  assert.equal(hosting.unknownHost,421);
  assert.equal(hosting.unknownPath,404);
  assert.deepEqual(hosting.sites.map(s=>s.origin),[plan.customer,plan.admin]);
  assert.deepEqual(hosting.health,{...plan.backend,forwardCredentials:false,followRedirects:false});
  assert.equal(hosting.indexing,false);
  assert.equal(hosting.cache.html,'no-store');
});
test('Keep runtime values out of the release and reject injected settings',()=>{
  assert.ok(!JSON.stringify(read('release')).includes('mongodb+srv://'));
  for (const change of [{publish:true},{MONGODB_URI:'private'},{access:'public'}]) {
    assert.throws(()=>packageEntries(rev,{...plan,...change},site(),site(true)));
  }
});
test('Bind every entry to its size and digest independent of discovery order',()=>{
  const reversed=new Map([...site()].reverse());
  const rows=inventoryRows(expected);
  assert.deepEqual(inventoryRows(packageEntries(rev,plan,reversed,site(true))),rows);
  for (const row of rows) {
    assert.equal(row.bytes,expected.get(row.path).length);
    assert.equal(row.sha256,hash(expected.get(row.path)));
  }
});
test('Reject paths outside the approved static roots and long names',()=>{
  for (const path of ['../.env','a\\b.js','control/hosting.json','assets/x.js.map','assets/'+ 'a'.repeat(165)+'-12345678.js']) {
    assert.throws(()=>packageEntries(rev,plan,site().set(path,Buffer.from('x')),site(true)));
  }
});
test('Reject extra, missing and renamed entries after ZIP readback',()=>{
  const extra=make().set('backend/.env',Buffer.from('extra'));
  assert.throws(()=>verifyContents(expected,extra));
  const missing=make();
  missing.delete('frontend/dist/assets/lazy-12345678.js');
  assert.throws(()=>verifyContents(expected,missing));
  assert.throws(()=>verifyContents(expected,missing.set('extra',Buffer.from('x'))));
});
test('Detect same-length byte changes in every entry, including controls',()=>{
  for (const path of expected.keys()) {
    const copy=make();
    copy.get(path)[0]^=1;
    assert.throws(()=>verifyContents(expected,copy));
  }
});
test('Reject a valid pair produced for a different revision or different plan',()=>{
  assert.throws(()=>verifyContents(expected,packageEntries('2'.repeat(40),plan,site(),site(true))));
  const other={...plan,backend:{...plan.backend,port:5100}};
  assert.throws(()=>verifyContents(expected,packageEntries(rev,other,site(),site(true))));
});
test('Reject swapped sites, private lazy chunks and too many files',()=>{
  assert.throws(()=>packageEntries(rev,plan,site(true),site()));
  assert.throws(()=>packageEntries(rev,plan,site().set('assets/lazy-12345678.js',Buffer.from('JWT_ACCESS_SECRET')),site(true)));
  const many=site();
  for (let i=0;i<1024;i++) many.set('assets/chunk'+i+'-12345678.js',Buffer.from('x'));
  assert.throws(()=>packageEntries(rev,plan,many,site(true)));
});
