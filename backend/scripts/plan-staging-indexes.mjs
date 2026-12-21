import mongoose from 'mongoose';
import {startupPolicy} from '../src/config/stagingPolicy.js';
import {connectHealthDatabase} from '../src/config/stagingHealth.js';
import {indexPlan,inspectStagingIndexes,verifySchemaPlan} from '../src/config/stagingIndexes.js';

const args = process.argv.slice(2);
let connected = false;
try {
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) {
    throw new Error('Invalid arguments');
  }
  const config = args.length ? startupPolicy(process.env) : null;
  if (config && config.mode !== 'staging') throw new Error('Staging required');
  process.env.NODE_ENV = 'production';
  await import('../src/app.js');
  verifySchemaPlan(mongoose.models);
  const plan = indexPlan();
  if (!config) {
    console.log(JSON.stringify({mode:'offline',collections:Object.keys(plan).length,
      indexes:Object.values(plan).flat().length,plan},null,2));
  } else {
    await connectHealthDatabase(process.env.MONGODB_URI,config.dbName,true);
    connected = true;
    const report = await inspectStagingIndexes(mongoose.connection.db,config.dbName);
    console.log(JSON.stringify(report,null,2));
    if (!report.ready) process.exitCode = 2;
  }
} catch {
  console.error('Index planning failed. Check arguments, model declarations, staging settings and metadata access.');
  process.exitCode = 1;
} finally {
  if (connected) {
    try { await mongoose.disconnect(); }
    catch { console.error('Index inspection disconnect failed.'); process.exitCode = 1; }
  }
}
