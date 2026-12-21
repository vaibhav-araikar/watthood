import {createHash} from 'node:crypto';
import {isMigrationName} from './stagingFixture.mjs';
import mongoose from 'mongoose';
import {startupPolicy} from '../src/config/stagingPolicy.js';
import {indexPlan,inspectStagingIndexes,verifySchemaPlan,inspectionDiagnostic}
  from '../src/config/stagingIndexes.js';

const plan = indexPlan();
const names = Object.keys(plan);
const flag = 'WATTHOOD_STAGING_MIGRATION';

class MigrationError extends Error {}
function requireCondition(condition,message) {
  if (!condition) throw new MigrationError(message);
}
export function safeFailure(error) {
  return error instanceof MigrationError ? error.message : inspectionDiagnostic(error);
}

function parse(args) {
  if (args.length === 0 || (args.length === 1 && args[0] === '--dry-run')) return null;
  requireCondition(args.length === 2 && args[0] === '--apply' &&
    typeof args[1] === 'string' && /^[a-f0-9]{64}$/.test(args[1]),
    'Expected --dry-run or --apply followed by the reviewed plan ID.');
  return args[1];
}

// Validate before connecting and again when selecting the connected target.
export function migrationRequest(env,args) {
  const approval = parse(args);
  const config = startupPolicy(env);
  requireCondition(config.mode === 'staging','Staging configuration required.');
  if (approval) {
    requireCondition(env[flag] === 'create-missing-collections',
      'Explicit staging migration confirmation required.');
  } else {
    requireCondition(env[flag] === undefined,'Remove the migration confirmation before planning.');
  }
  return {host:env.STAGING_MONGODB_HOST,dbName:config.dbName,approval};
}

export function checkConnection(db,request) {
  requireCondition(db?.databaseName === 'watthood_staging' && db.databaseName === request.dbName &&
    db.client.options.tls === true && db.client.options.srvHost === request.host &&
    typeof request.host === 'string' && request.host.endsWith('.mongodb.net'),
    'Connected target does not match staging.');
}

// The ID identifies the reviewed action set. It is not a password or a grant.
export function migrationPlan(report,target) {
  requireCondition(report?.collections === names.length && report.indexes === Object.values(plan).flat().length &&
    report.rows?.length === names.length,'Incomplete migration inventory.');
  const blocked = [], create = [];
  for (const [i,row] of report.rows.entries()) {
    requireCondition(row.name === names[i],'Unexpected migration inventory.');
    if (row.status === 'ready') continue;
    if (row.status !== 'absent') {
      blocked.push(row.name);
      continue;
    }
    create.push({name:row.name,indexes:plan[row.name].length});
  }
  if (blocked.length) return {status:'blocked',blocked};
  if (!create.length) return {status:'ready',create:[]};
  const planId = createHash('sha256').update(JSON.stringify({
    version:1,host:target.host,dbName:target.dbName,setName:target.setName,plan,create
  })).digest('hex');
  return {status:'planned',planId,create};
}

async function inspect(db,target) {
  requireCondition(db.databaseName === target.dbName,'Unexpected database.');
  const hello = await db.admin().command({hello:1});
  requireCondition(hello.isWritablePrimary === true && typeof hello.setName === 'string' &&
    hello.setName.length > 0,'Replica set primary required.');
  const report = await inspectStagingIndexes(db,target.dbName);
  return migrationPlan(report,{...target,setName:hello.setName});
}

// Build indexes only on collections created in this same transaction.
// Never fall back to a non-transactional write, repair, drop, or data rewrite.
async function createMissing(db,create) {
  const session = db.client.startSession();
  let step = 'starting transaction';
  try {
    session.startTransaction({readConcern:{level:'local'},writeConcern:{w:'majority'},
      readPreference:'primary',maxCommitTimeMS:20000});
    for (const {name} of create) {
      step = 'creating '+name;
      await db.createCollection(name,{session});
      const specs = structuredClone(plan[name]);
      if (!specs.length) continue;
      step = 'indexing '+name;
      await db.collection(name).createIndexes(specs,{session});
    }
    step = 'committing transaction';
    await session.commitTransaction();
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction().catch(() => {});
    throw new MigrationError('Stopped while '+step+'. '+inspectionDiagnostic(error)+
      '. Inspect current state with a fresh dry run before retrying.');
  } finally {
    await session.endSession();
  }
}

async function execute(target) {
  verifySchemaPlan(mongoose.models);
  const db = mongoose.connection.db;
  const preview = await inspect(db,target);
  if (!target.approval || preview.status === 'blocked') return preview;
  requireCondition(preview.status === 'planned' && preview.planId === target.approval,
    'Stale or mismatched plan. Run a new dry run.');
  requireCondition(mongoose.connection.readyState === 1 && db === mongoose.connection.db &&
    db.databaseName === target.dbName,'Database changed during review.');
  await createMissing(db,preview.create);
  try {
    const result = await inspect(db,target);
    if (result.status === 'ready') return {status:'applied',planId:preview.planId,
      collections:preview.create.length,indexes:preview.create.reduce((n,row) => n+row.indexes,0)};
  } catch {
    throw new MigrationError('Commit acknowledged. Post-check failed. Inspect again before proceeding.');
  }
  throw new MigrationError('Commit acknowledged. Indexes still require review. Keep startup closed.');
}

export async function runStagingMigration(args) {
  const request = migrationRequest(process.env,args);
  checkConnection(mongoose.connection.db,request);
  return execute(request);
}

// Only the isolated rehearsal imports this entry. The CLI cannot select a test target.
export async function rehearseMigration(dbName,args) {
  requireCondition(process.env.NODE_ENV === 'test' && process.env.WATTHOOD_ENV === undefined &&
    process.env[flag] === undefined && isMigrationName(dbName) &&
    mongoose.connection.readyState === 1 && mongoose.connection.db?.databaseName === dbName,
    'Test migration requires the connected disposable database.');
  return execute({dbName,host:'isolated-test',approval:parse(args)});
}
