import { createServer } from 'node:http';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { HEALTH_ROUTE } from '@watthood/shared';
import { inspectStagingIndexes, verifySchemaPlan } from './stagingIndexes.js';
import { startupPolicy } from './stagingPolicy.js';

export async function connectHealthDatabase(uri, dbName, tls) {
  if (mongoose.connection.readyState !== 0) throw new Error('Expected a disconnected database');
  // Override schema initialization before opening the connection. No migration is run here.
  mongoose.set('autoCreate',false);
  mongoose.set('autoIndex',false);
  try {
    await mongoose.connect(uri,{
      dbName,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000,
      ...(tls ? {tls:true} : {})
    });
    const db = mongoose.connection.db;
    if (db?.databaseName !== dbName) throw new Error('Unexpected database');
    const hello = await db.admin().command({hello:1});
    if (!hello.setName || !hello.isWritablePrimary) throw new Error('Replica set primary required');
    await db.command({ping:1});
  } catch {
    await mongoose.disconnect().catch(() => {});
    throw new Error('Health database check failed');
  }
}

export async function listenForHealth(app, port) {
  const server = createServer((req,res) => {
    res.setHeader('Cache-Control','no-store');
    if (req.method === 'GET' && req.url === HEALTH_ROUTE) return app(req,res);
    res.writeHead(404,{'Content-Type':'application/json'});
    res.end('{"success":false,"message":"Not found"}');
  });
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  let closing;
  function stop() {
    if (!closing) {
      closing = new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      }).then(() => mongoose.disconnect());
    }
    return closing;
  }
  return {port:server.address().port,stop};
}

// Only the staging entry uses this gate. The lower-level listener remains testable in isolation.
export async function listenWhenReady(app, port, expectedName) {
  let incomplete = false;
  try {
    verifySchemaPlan(mongoose.models);
    const db = mongoose.connection.db;
    const report = await inspectStagingIndexes(db,expectedName);
    if (mongoose.connection.db !== db || mongoose.connection.readyState !== 1) {
      throw new Error('Lost database connection');
    }
    if (!report.ready) {
      incomplete = true;
      throw new Error('Index readiness incomplete');
    }
    return await listenForHealth(app,port);
  } catch (error) {
    await mongoose.disconnect();
    if (incomplete) throw Object.assign(new Error('Staging readiness incomplete'),{code:'INDEX_NOT_READY'});
    throw new Error('Staging readiness or listener failed',{cause:error});
  }
}

export async function startStagingHealth(app) {
  const config = startupPolicy(process.env);
  if (config.mode !== 'staging') throw new Error('Staging required');
  await connectHealthDatabase(process.env.MONGODB_URI,config.dbName,true);
  const listener = await listenWhenReady(app,config.port,config.dbName);
  const shutdown = () => listener.stop().catch(() => {
    console.error('Staging shutdown failed');
    process.exitCode = 1;
  });
  process.once('SIGINT',shutdown);
  process.once('SIGTERM',shutdown);
  console.log('Staging health ready on loopback. Application routes remain closed.');
}
