import assert from 'node:assert/strict';
import {cp,mkdtemp,realpath,readFile,rename,rm,writeFile,appendFile} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {readExample,releaseRecord} from './stagingHosting.mjs';
import {bundle} from './verify-staging-routing.mjs';

let step='snapshot isolation';
async function run() {
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  assert.equal(basename(root),'repo');
  assert.match(basename(dirname(root)),/^WH19-[a-f0-9]{32}$/);
  assert.equal(dirname(dirname(root)),await realpath(tmpdir()));
  assert.equal(process.env.NODE_ENV,'production');
  for (const key of ['MONGODB_URI','WATTHOOD_TEST_MONGO_URI','WATTHOOD_ENV','WATTHOOD_STAGING_MIGRATION']) {
    assert.equal(process.env[key],undefined);
  }
  assert.equal(process.argv.length,3);
  const revision=process.argv[2];
  const example=await readExample();
  async function record(dir) {
    return releaseRecord(revision,example,await bundle(dir,'frontend'),await bundle(dir,'admin'));
  }
  step='release inventory';
  const candidate=await record(root);
  for (const project of ['frontend','admin']) {
    const data=candidate.manifest[project];
    console.log('PASS: '+project+' inventory, '+data.entries.length+' files, '+data.mainBytes+' entry bytes.');
  }
  console.log('Local paired build ID: '+candidate.id);
  const work=await mkdtemp(join(dirname(root),'switch-'));
  const pointer=join(work,'current');
  const read=()=>readFile(pointer,'utf8');
  // A single test process owns these slots. Neither path can be supplied by the caller.
  const oldDir=join(work,'prior'),newDir=join(work,'candidate');
  try {
    step='temporary release copies';
    for (const site of ['frontend','admin']) {
      for (const dir of [oldDir,newDir]) {
        const html=join(dir,site,'dist','index.html');
        await cp(join(root,site,'dist'),dirname(html),{recursive:true,errorOnExist:true,force:false});
        if (dir===oldDir) await appendFile(html,'\n<!-- synthetic prior revision -->\n');
      }
    }
    const prior=await record(oldDir);
    assert.notEqual(prior.id,candidate.id);
    assert.equal((await record(newDir)).id,candidate.id);
    const slots=new Map([[prior.id,oldDir],[candidate.id,newDir]]);
    await writeFile(pointer,prior.id,{flag:'wx'});

    async function verify(id) {
      if (!slots.has(id) || (await record(slots.get(id))).id!==id) throw new Error('Unverified release');
    }
    async function select(from,to) {
      if (await read()!==from) throw new Error('Stale selection');
      await verify(to);
      await writeFile(pointer+'.new',to,{flag:'wx'});
      await rename(pointer+'.new',pointer);
    }
    async function trial(afterSwitch) {
      await verify(prior.id);
      await select(prior.id,candidate.id);
      try {
        await afterSwitch();
        assert.equal(await read(),candidate.id);
        await verify(candidate.id);
      } catch (failure) {
        await select(candidate.id,prior.id);
        await verify(await read());
        throw failure;
      }
    }
    step='stale selection and pre-switch integrity';
    await assert.rejects(select(candidate.id,prior.id),/Stale selection/);
    const adminHtml=join(newDir,'admin','dist','index.html');
    const original=await readFile(adminHtml);
    await appendFile(adminHtml,'<!-- changed -->');
    await assert.rejects(trial(async()=>{}),/Unverified release/);
    assert.equal(await read(),prior.id);
    await writeFile(adminHtml,original);
    console.log('PASS: Stale selection and changed admin HTML blocked before switching.');

    step='post-switch rollback';
    const customerHtml=join(newDir,'frontend','dist','index.html');
    const previous=await readFile(customerHtml);
    await assert.rejects(trial(async()=>{await appendFile(customerHtml,'<!-- changed -->');}),/Unverified release/);
    assert.equal(await read(),prior.id);
    await verify(prior.id);
    await writeFile(customerHtml,previous);
    console.log('PASS: Changed customer HTML after switch restored and rechecked the prior pair.');

    step='clean selection and manual rollback';
    await trial(async()=>{});
    await select(candidate.id,prior.id);
    assert.equal(await read(),prior.id);
    await verify(prior.id);
    assert.equal((await record(root)).id,candidate.id);
    console.log('PASS: Paired selection and rollback rehearsed in temporary storage. Original builds unchanged.');
  } finally { await rm(work,{recursive:true,force:true}); }
}

run().catch(()=>{
  console.error('FAIL: Offline hosting rehearsal at '+step+'. Release remains on hold.');
  process.exitCode=1;
});
