import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {indexPlan,verifySchemaPlan,matchesIndex,compareIndexes,inspectStagingIndexes,inspectionDiagnostic}
  from '../src/config/stagingIndexes.js';

const plan = indexPlan();
const primary = {name:'_id_',key:{_id:1}};
const meta = name => ({name,type:'collection',options:{}});
const indexes = name => [primary,...plan[name].map((spec,i) => ({...spec,name:'example_'+i,v:2}))];
const slots = (list,options = {}) => compareIndexes('bookingSlots',{...meta('bookingSlots'),options},list);
const models = specs => Object.entries(specs).map(([name,entries]) => ({
  collection:{name},schema:{indexes:() => entries.map(({key,...options}) => [key,options])}
}));

test('Pin the application index inventory and protect the source plan',() => {
  const copy = indexPlan();
  const all = Object.values(copy).flat();
  assert.equal(Object.keys(copy).length,23);
  assert.equal(all.length,52);
  assert.equal(all.filter(i => i.unique).length,20);
  assert.equal(all.filter(i => i.partialFilterExpression).length,5);
  assert.equal(all.filter(i => i.expireAfterSeconds === 0).length,6);
  copy.bookingSlots[0].key.startsAt = -1;
  assert.deepEqual(indexPlan(),plan);
});
test('Allow declaration reordering but preserve compound key order',() => {
  const changed = indexPlan();
  changed.bookings.reverse();
  verifySchemaPlan(models(changed).reverse());
  changed.bookingSlots[0].key = {startsAt:1,chargerId:1};
  assert.throws(() => verifySchemaPlan(models(changed)),/schema plan/);
});
test('Fail on duplicate, missing and newly registered models or indexes',() => {
  const list = models(plan);
  assert.throws(() => verifySchemaPlan([...list,list[0]]),/Duplicate/);
  assert.throws(() => verifySchemaPlan(list.slice(1)),/collection plan/);
  assert.throws(() => verifySchemaPlan(models({...plan,unplanned:[]})),/collection plan/);
  assert.throws(() => verifySchemaPlan(models({...plan,vehicles:[]})),/schema plan/);
  assert.throws(() => verifySchemaPlan(models({...plan,vehicles:[...plan.vehicles,{key:{x:1}}]})),/Additional/);
});
test('Accept equivalent index names and ignore MongoDB storage version',() => {
  for (const name of Object.keys(plan)) {
    assert.equal(compareIndexes(name,meta(name),indexes(name).reverse()).status,'ready');
  }
});
test('Require the exact expiration interval including zero',() => {
  const ttl = plan.authSessions[1];
  assert.equal(matchesIndex({key:ttl.key},ttl),false);
  assert.equal(matchesIndex({...ttl,expireAfterSeconds:1},ttl),false);
  assert.equal(matchesIndex(ttl,{key:ttl.key}),false);
});
test('Keep the partial unique constraint on active charging sessions',() => {
  const original = plan.chargingSessions[1];
  const copy = structuredClone(original);
  copy.partialFilterExpression.status.$in.pop();
  assert.equal(matchesIndex(copy,original),false);
  assert.equal(matchesIndex({...original,unique:false},original),false);
});
test('Reject hidden, unfinished, sparse and collation-dependent indexes',() => {
  const original = plan.bookingSlots[0];
  for (const key of ['hidden','buildUUID','prepareUnique','sparse','collation']) {
    assert.equal(matchesIndex({...original,[key]:true},original),false);
  }
});
test('Keep geospatial type and sort direction intact',() => {
  assert.equal(matchesIndex({key:{location:1}},plan.chargers[1]),false);
  assert.equal(matchesIndex({key:{adminId:1,createdAt:1}},plan.adminAuditLogs[0]),false);
});
test('Identify absent collections even when only the primary index is required',() => {
  assert.equal(compareIndexes('chargingAuthorizations',null,[]).status,'absent');
  assert.equal(compareIndexes('chargingAuthorizations',meta('chargingAuthorizations'),[]).status,'review');
  assert.throws(() => compareIndexes('foreign',null,[]),/Unknown/);
});
test('Require ordinary collections with a valid primary index',() => {
  const list = indexes('bookingSlots');
  for (const options of [{capped:true},{timeseries:{}},{clusteredIndex:{}},{collation:{}},{expireAfterSeconds:0}]) {
    assert.equal(slots(list,options).status,'unsupported');
  }
  assert.equal(compareIndexes('bookingSlots',{name:'bookingSlots',type:'view'},[]).status,'unsupported');
  assert.equal(slots([...list,primary]).status,'review');
  assert.equal(slots([{name:'_id_',key:{other:1}},...list.slice(1)]).status,'review');
});
test('Distinguish missing, conflicting and ambiguous slot indexes',() => {
  const [id,unique,other] = indexes('bookingSlots');
  assert.deepEqual(slots([id,other]),{name:'bookingSlots',status:'incomplete',missing:[0],conflicts:[],extra:0});
  assert.deepEqual(slots([id,{...unique,unique:false},other]).conflicts,[0]);
  assert.deepEqual(slots([id,unique,other,{...unique,name:'duplicate'}]).conflicts,[0]);
});
test('Block additional indexes without printing unexpected keys or names',() => {
  const row = slots([...indexes('bookingSlots'),{name:'privateName',key:{privateKey:1}}]);
  assert.equal(row.status,'review');
  assert.equal(row.extra,1);
  assert.ok(!JSON.stringify(row).includes('private'));
});
test('Deny a wrong target before reading metadata and propagate access failures',async () => {
  const db = {databaseName:'fixture',listCollections(){throw new Error('metadata denied');}};
  await assert.rejects(inspectStagingIndexes(db,'another'),/Unexpected database/);
  await assert.rejects(inspectStagingIndexes(db,'fixture'),/listCollections names failed/);
});
test('Inspect only planned namespaces and require the entire metadata response',async () => {
  const db = {databaseName:'fixture',
    listCollections(filter) {
      assert.deepEqual(filter,{});
      return {toArray:async () => Object.keys(plan).map(meta)};
    },
    async command(cmd) {
      assert.equal(cmd.includeBuildUUIDs,true);
      return {cursor:{id:0,firstBatch:indexes(cmd.listIndexes)}};
    }};
  assert.equal((await inspectStagingIndexes(db,'fixture')).ready,true);
  db.command = async () => ({cursor:{id:1,firstBatch:[]}});
  await assert.rejects(inspectStagingIndexes(db,'fixture'),/Incomplete/);
});
test('The planner has no apply mode and refuses a development check',() => {
  const file = fileURLToPath(new URL('../scripts/plan-staging-indexes.mjs',import.meta.url));
  for (const arg of ['--apply','--check']) {
    const run = spawnSync(process.execPath,[file,arg],{encoding:'utf8',timeout:20000,
      env:{...process.env,NODE_ENV:'development',WATTHOOD_ENV:'invalid',MONGODB_URI:'private-value'}});
    assert.equal(run.status,1);
    assert.equal(run.stdout,'');
    assert.match(run.stderr,/Index planning failed/);
    assert.ok(!run.stderr.includes('private-value'));
  }
});

test('An empty database requires only the unfiltered name lookup',async () => {
  let reads = 0;
  const db = {databaseName:'fixture',listCollections(filter,options) {
    reads++;
    assert.deepEqual(filter,{});
    assert.deepEqual(options,{nameOnly:true});
    return {toArray:async () => []};
  }};
  const result = await inspectStagingIndexes(db,'fixture');
  assert.equal(reads,1);
  assert.equal(result.ready,false);
  assert.equal(result.rows.length,23);
  assert.ok(result.rows.every(row => row.status === 'absent'));
});

test('Keep foreign metadata out of index queries and reports',async () => {
  const db = {databaseName:'fixture',listCollections(filter,{nameOnly}) {
    return {toArray:async () => [meta('privateName'),nameOnly ?
      {name:'vehicles',type:'collection'} : {...meta('vehicles'),options:{capped:true}}]};
  },async command(cmd) {
    assert.equal(cmd.listIndexes,'vehicles');
    return {cursor:{id:0,firstBatch:indexes('vehicles')}};
  }};
  const result = await inspectStagingIndexes(db,'fixture');
  assert.equal(result.rows.find(row => row.name === 'vehicles').status,'unsupported');
  assert.ok(!JSON.stringify(result).includes('privateName'));
});

test('Fail closed on incomplete or changing collection metadata',async () => {
  for (const details of [[],[meta('bookings')],[meta('vehicles'),meta('vehicles')],
    [{name:'vehicles',type:'view'}],[{name:'vehicles',type:'collection'}]]) {
    const db = {databaseName:'fixture',listCollections(filter,{nameOnly}) {
      return {toArray:async () => nameOnly ? [meta('vehicles')] : details};
    }};
    await assert.rejects(inspectStagingIndexes(db,'fixture'),/changed|Ambiguous|Missing/);
  }
});

test('Report only the failing operation and numeric code on catalog or index denial',async () => {
  const failure = Object.assign(new Error('sensitive example'),{code:13,name:'privateName'});
  for (const phase of ['listCollections names','listCollections options','listIndexes vehicles']) {
    const db = {databaseName:'fixture',listCollections(filter,{nameOnly}) {
      return {toArray:async () => {
        if (phase === (nameOnly ? 'listCollections names' : 'listCollections options')) throw failure;
        return [meta('vehicles')];
      }};
    },async command(){throw failure;}};
    await assert.rejects(inspectStagingIndexes(db,'fixture'),error => {
      assert.equal(inspectionDiagnostic(error),phase+' failed (code 13)');
      assert.ok(!error.stack.includes('sensitive example'));
      return true;
    });
  }
  assert.equal(inspectionDiagnostic({name:'private',message:'secret',code:'secret'}),'Operation failed');
});
