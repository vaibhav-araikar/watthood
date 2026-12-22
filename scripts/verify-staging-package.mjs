import assert from 'node:assert/strict';
import {readFile,writeFile,realpath,mkdir,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from './verify-staging-routing.mjs';
import {readExample} from './stagingHosting.mjs';
import {packageEntries,inventoryRows,verifyContents} from './stagingPackage.mjs';

let phase='temporary workspace';
try {
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  const work=dirname(root);
  const [mode,revision]=process.argv.slice(2);
  assert.equal(process.argv.length,4);
  assert.ok(['prepare','compare'].includes(mode));
  assert.equal(basename(root),'repo');
  assert.match(basename(work),/^WH19-[a-f0-9]{32}$/);
  assert.equal(dirname(work),await realpath(tmpdir()));
  assert.equal(process.env.NODE_ENV,'production');
  for (const key of ['MONGODB_URI','WATTHOOD_TEST_MONGO_URI','WATTHOOD_ENV','WATTHOOD_STAGING_MIGRATION']) {
    assert.equal(process.env[key],undefined);
  }
  phase='inventory from production builds';
  const source=packageEntries(revision,await readExample(),await bundle(root,'frontend'),await bundle(root,'admin'));
  if (mode==='prepare') {
    phase='build manifest and private hosting configuration';
    await mkdir(join(work,'control'));
    for (const [path,data] of source) {
      if (path.startsWith('control/')) await writeFile(join(work,path),data,{flag:'wx'});
    }
    await writeFile(join(work,'expected.json'),JSON.stringify(inventoryRows(source)),{flag:'wx'});
    console.log('PASS: Private hosting settings and two separate static roots prepared.');
  } else {
    phase='archive round trip';
    const copy=join(work,'roundtrip');
    const actual=new Map();
    for (const entry of await readdir(copy,{recursive:true,withFileTypes:true})) {
      assert.ok(entry.isFile() || entry.isDirectory());
      if (entry.isDirectory()) continue;
      const path=join(entry.parentPath,entry.name);
      const key=relative(copy,path).split(sep).join('/');
      assert.ok(source.has(key) && !actual.has(key));
      actual.set(key,await readFile(path));
    }
    const id=verifyContents(source,actual);
    console.log('PASS: All '+actual.size+' ZIP entries match both builds and control files.');
    console.log('Paired build ID: '+id);
  }
} catch {
  console.error('FAIL: Staging package at '+phase+'. No publication allowed.');
  process.exitCode=1;
}
