import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readExample} from './stagingHosting.mjs';
import {packageEntries} from './stagingPackage.mjs';
import {routingHosts,customer,admin} from './stagingRouting.mjs';
import {privateSites,readMembers} from './stagingPackageHttps.mjs';

const rev='f'.repeat(40);
const plan=await readExample();
const js='assets/index-12345678.js';
function build(isAdmin) {
  return new Map([
    ['index.html',Buffer.from((isAdmin?'<meta name="robots" content="noindex,nofollow">':'')+
      '<div id="root"></div><script src="/'+js+'"></script>')],
    [js,Buffer.from(isAdmin?'fetch("/api/v1/admin/auth/login")':'const http={baseURL:"/api/v1"},links=["/login","/discover"]')]
  ]);
}
const make=()=>packageEntries(rev,plan,build(false),build(true));
const parse=files=>privateSites(files,rev,plan);
test('Keep the original local TLS names and allow only the fixed packaged pair',()=>{
  assert.deepEqual(routingHosts(),[customer,admin]);
  assert.deepEqual(routingHosts('package'),['app.stage.example.test','admin.stage.example.test']);
  assert.throws(()=>routingHosts('custom'));
});
test('Separate identical filenames by site without returning control files',()=>{
  const {frontend,adminFiles}=parse(make());
  assert.deepEqual(frontend,build(false));
  assert.deepEqual(adminFiles,build(true));
  assert.notDeepEqual(frontend.get(js),adminFiles.get(js));
});
test('Copy validated static bytes independently of the input buffers',()=>{
  const archive=make();
  const {frontend}=parse(archive);
  archive.get('frontend/dist/'+js).fill(0);
  assert.deepEqual(frontend,build(false));
});
test('Require the exact source revision and both private controls',()=>{
  assert.throws(()=>privateSites(make(),'1'.repeat(40),plan));
  for (const path of ['control/hosting.json','control/release.json']) {
    const source=make();
    source.delete(path);
    assert.throws(()=>parse(source));
  }
});
test('Reject changed metadata even when build files are unchanged',()=>{
  for (const change of [{publish:true},{unknownPath:200},{access:'public'},{health:{port:5000}}]) {
    const files=make();
    const path='control/hosting.json';
    files.set(path,Buffer.from(JSON.stringify({...JSON.parse(files.get(path)),...change},null,2)+'\n'));
    assert.throws(()=>parse(files));
  }
});
test('Reject an altered site, unknown roots and additional control members',()=>{
  for (const key of ['admin/dist/'+js,'frontend/dist/../index.html','control/extra.json','backend/.env','docs/a.txt']) {
    assert.throws(()=>parse(make().set(key,Buffer.from('other'))));
  }
});
test('Read numbered files, reject duplicate names and detect stray members',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'WH312test-'));
  try {
    const files=make();
    const names=[...files.keys()];
    for (const [i,name] of names.entries()) await writeFile(join(dir,i+'.bin'),files.get(name));
    const setNames=rows=>writeFile(join(dir,'members.json'),JSON.stringify(rows));
    await setNames(names);
    assert.deepEqual(await readMembers(dir),files);
    await setNames([...names.slice(0,-1),names[0].toUpperCase()]);
    await assert.rejects(readMembers(dir));
    await setNames(names);
    await writeFile(join(dir,'other'),'x');
    await assert.rejects(readMembers(dir));
  } finally { await rm(dir,{recursive:true,force:true}); }
});
