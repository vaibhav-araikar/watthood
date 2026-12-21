import mongoose from 'mongoose';
import {connectHealthDatabase} from '../src/config/stagingHealth.js';
import {migrationRequest,runStagingMigration,safeFailure} from './stagingMigration.mjs';

const args = process.argv.slice(2);
let phase = 'validating configuration and arguments';
try {
  const request = migrationRequest(process.env,args);
  phase = 'loading application models';
  await import('../src/app.js');
  phase = 'connecting to staging';
  await connectHealthDatabase(process.env.MONGODB_URI,request.dbName,true);
  phase = 'checking the migration';
  const result = await runStagingMigration(args);
  console.log(JSON.stringify({mode:request.approval ? 'apply' : 'dry-run',...result},null,2));
  if (result.status === 'blocked') process.exitCode = 2;
} catch (error) {
  console.error('Stopped while '+phase+'. '+safeFailure(error));
  process.exitCode = 1;
} finally {
  try { await mongoose.disconnect(); }
  catch { console.error('Database disconnect failed. Check state before retrying.'); process.exitCode = 1; }
}
