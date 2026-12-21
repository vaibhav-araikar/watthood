import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as equal} from 'node:util';

// A reviewed snapshot makes schema changes visible before anyone plans an index build.
const plan = JSON.parse(readFileSync(new URL('./stagingIndexPlan.json',import.meta.url),'utf8'));
const names = Object.keys(plan);
const total = Object.values(plan).flat().length;
export const indexPlan = () => structuredClone(plan);

export function verifySchemaPlan(models) {
  const declared = {};
  for (const model of Object.values(models)) {
    const name = model.collection.name;
    if (Object.hasOwn(declared,name)) throw new Error('Duplicate model collection');
    declared[name] = model.schema.indexes().map(([key,options]) => ({key,...options}));
  }
  if (!equal(Object.keys(declared).sort(),[...names].sort())) throw new Error('Staging collection plan changed');
  for (const name of names) {
    const remaining = declared[name].slice();
    for (const spec of plan[name]) {
      const found = remaining.findIndex(actual => equal(actual,spec) &&
        equal(Object.entries(actual.key),Object.entries(spec.key)));
      if (found < 0) throw new Error('Staging schema plan changed for '+name);
      remaining.splice(found,1);
    }
    if (remaining.length) throw new Error('Additional schema index for '+name);
  }
}

function sameKey(actual, expected) {
  return !!actual?.key && equal(Object.entries(actual.key),Object.entries(expected.key));
}

export function matchesIndex(actual, expected) {
  if (!sameKey(actual,expected)) return false;
  if (actual.buildUUID != null || actual.prepareUnique || actual.hidden || actual.sparse || actual.collation) return false;
  return (actual.unique ?? false) === (expected.unique ?? false) &&
    actual.expireAfterSeconds === expected.expireAfterSeconds &&
    equal(actual.partialFilterExpression,expected.partialFilterExpression);
}

// Report only known collection names and static plan positions, never database-supplied names or records.
export function compareIndexes(name, metadata, indexes) {
  if (!Object.hasOwn(plan,name)) throw new Error('Unknown staging collection');
  const specs = plan[name];
  if (!metadata) return {name,status:'absent',missing:specs.map((_,i) => i),conflicts:[],extra:0};
  const options = metadata.options ?? {};
  if (metadata.name !== name || metadata.type !== 'collection' || options.capped || options.timeseries ||
      options.clusteredIndex || options.collation || options.expireAfterSeconds !== undefined) {
    return {name,status:'unsupported',missing:[],conflicts:[],extra:0};
  }
  const ids = indexes.filter(i => i.name === '_id_');
  const primary = ids.length === 1 && matchesIndex(ids[0],{key:{_id:1}});
  const other = indexes.filter(i => i.name !== '_id_');
  const missing = [], conflicts = [];
  for (const [position,spec] of specs.entries()) {
    const candidates = other.filter(i => sameKey(i,spec));
    if (!candidates.length) missing.push(position);
    else if (candidates.length !== 1 || !matchesIndex(candidates[0],spec)) conflicts.push(position);
  }
  const extra = other.filter(i => !specs.some(spec => sameKey(i,spec))).length;
  const status = !primary || conflicts.length || extra ? 'review' : missing.length ? 'incomplete' : 'ready';
  return {name,status,missing,conflicts,extra};
}

// Never include credentials, raw driver messages or untrusted namespace names in diagnostics.
class InspectionFailure extends Error {}
export function inspectionDiagnostic(error) {
  const label = error instanceof InspectionFailure ? error.message :
    error?.name === 'AssertionError' ? 'AssertionError' : 'Operation failed';
  return Number.isSafeInteger(error?.code) ? label+' (code '+error.code+')' : label;
}

function safeIndexFailure(operation, error) {
  const failure = new InspectionFailure(operation+' failed');
  if (Number.isSafeInteger(error?.code)) failure.code = error.code;
  return failure;
}

async function catalog(db, nameOnly) {
  const operation = nameOnly ? 'listCollections names' : 'listCollections options';
  let entries;
  try {
    // Use the same unfiltered catalog request as the database ownership check.
    entries = await db.listCollections({},{nameOnly}).toArray();
  } catch (error) {
    throw safeIndexFailure(operation,error);
  }
  const result = new Map();
  for (const item of entries) {
    if (typeof item?.name !== 'string' || !item.name) throw new InspectionFailure('Incomplete collection metadata');
    if (!Object.hasOwn(plan,item.name)) continue;
    if (result.has(item.name) || !item.type) throw new InspectionFailure('Ambiguous collection metadata');
    if (!nameOnly && item.type === 'collection' &&
        (!item.options || typeof item.options !== 'object' || Array.isArray(item.options))) {
      throw new InspectionFailure('Missing collection options');
    }
    result.set(item.name,item);
  }
  return result;
}

// This code has no index or collection mutation path.
export async function inspectStagingIndexes(db, expectedName) {
  if (!expectedName || db?.databaseName !== expectedName) throw new Error('Unexpected database');
  const present = await catalog(db,true);
  const byName = present.size ? await catalog(db,false) : present;
  if (present.size !== byName.size || [...present].some(([name,item]) => byName.get(name)?.type !== item.type)) {
    throw new InspectionFailure('Collection inventory changed during inspection');
  }
  const rows = [];
  for (const name of names) {
    const meta = byName.get(name);
    let indexes = [];
    if (meta?.type === 'collection') {
      // Request build identifiers explicitly. Never accept a partial list or an unfinished build.
      let cursor;
      try {
        ({cursor} = await db.command({listIndexes:name,includeBuildUUIDs:true,
          cursor:{batchSize:100},maxTimeMS:10000}));
      } catch (error) {
        throw safeIndexFailure('listIndexes '+name,error);
      }
      if (String(cursor?.id) !== '0' || !Array.isArray(cursor.firstBatch)) {
        throw new InspectionFailure('Incomplete index metadata');
      }
      indexes = cursor.firstBatch;
    }
    rows.push(compareIndexes(name,meta,indexes));
  }
  return {ready:rows.every(row => row.status === 'ready'),collections:names.length,indexes:total,rows};
}
