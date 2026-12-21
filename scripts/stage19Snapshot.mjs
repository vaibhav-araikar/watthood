import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync, readdirSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [action,source,folder,revision] = process.argv.slice(2);
const root = realpathSync(source);
const work = realpathSync(folder);
assert.equal(dirname(work),realpathSync(tmpdir()));
assert.match(basename(work),/^WH19-[0-9a-f]{32}$/);
const tree = join(work,'repo');
const apps = ['backend','frontend','admin'];
const git = (...args) => execFileSync('git',['-C',root,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
const link = app => join(tree,app,'node_modules');
const dependency = app => join(root,app,'node_modules');

if (action === 'export') {
  assert.deepEqual(readdirSync(work),[]);
  assert.match(revision,/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
  assert.equal(git('rev-parse','HEAD').trim(),revision);
  assert.equal(realpathSync(git('rev-parse','--show-toplevel').trim()),root);
  // The installed file dependency can refer to the original shared directory.
  git('diff','--quiet',revision,'--','shared',...apps.flatMap(a => [a+'/package.json',a+'/package-lock.json']));
  const paths = [...apps,'shared','scripts','docs'];
  for (const entry of git('ls-tree','-r','-z',revision,'--',...paths).split('\0').filter(Boolean)) {
    const file = entry.slice(entry.indexOf('\t')+1);
    assert.match(entry,/^100(?:644|755) blob /,'Expected ordinary committed files only');
    for (const part of file.split('/')) {
      assert.ok(!/^(?:node_modules|\.git|\.env(?:\..*)?)$/i.test(part) || part === '.env.example',
        'Unexpected tracked environment or dependency file');
    }
  }
  for (const app of apps) assert.ok(lstatSync(dependency(app)).isDirectory(),app+' dependencies required');
  git('archive','--format=zip','--output='+join(work,'snapshot.zip'),revision,'--',...paths);
} else if (action === 'attach') {
  for (const app of apps) symlinkSync(dependency(app),link(app),process.platform === 'win32' ? 'junction' : 'dir');
  const src = join(tree,'backend','src');
  const allowed = new Set(['services/bookingReconciliation.service.js','services/reconciliationWorker.service.js',
    'utils/reconciliationScheduler.js','utils/bookingReconciliation.js','models/bookingReconciliation.model.js']);
  const markers = /reconciliationWorker|reconciliationScheduler|bookingReconciliation|startTestReconciliationWorker|startReconciliationLoop|reconcileEndedBookings|RECONCILIATION_WORKER_TEST_ENABLED|BOOKING_RECONCILIATION_TEST_ENABLED/i;
  for (const file of readdirSync(src,{recursive:true})) {
    if (!/\.[cm]?[jt]s$/i.test(file) || allowed.has(file.replaceAll('\\','/'))) continue;
    const content = readFileSync(join(src,file),'utf8');
    const checked = file.replaceAll('\\','/') === 'utils/incidentReconciliation.js'
      ? content.replace('env.BOOKING_RECONCILIATION_TEST_ENABLED','') : content;
    if (markers.test(checked)) throw new Error('Unexpected recovery reference in '+file);
  }
  // Test production-mode rejection in this process only. Never open a DB connection.
  process.env.NODE_ENV = 'production';
  process.env.BOOKING_RECONCILIATION_TEST_ENABLED = 'true';
  process.env.RECONCILIATION_WORKER_TEST_ENABLED = 'true';
  const service = name => import(pathToFileURL(join(src,'services',name+'.service.js')).href);
  const {startTestReconciliationWorker} = await service('reconciliationWorker');
  const {reconcileEndedBookings} = await service('bookingReconciliation');
  assert.throws(() => startTestReconciliationWorker(),/Test recovery worker is disabled/);
  await assert.rejects(reconcileEndedBookings(),/Isolated booking reconciliation is disabled/);
  console.log('PASS: Recovery source isolation and disconnected production-mode denial');
} else if (action === 'detach') {
  for (const app of apps) {
    const path = link(app);
    const stat = lstatSync(path,{throwIfNoEntry:false});
    if (!stat) continue;
    assert.ok(stat.isSymbolicLink() && existsSync(dependency(app)) && realpathSync(path) === realpathSync(dependency(app)),
      'Unexpected dependency path. Refusing recursive cleanup.');
    unlinkSync(path);
  }
} else throw new Error('Unknown snapshot action');
