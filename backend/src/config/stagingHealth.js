import { createServer } from 'node:http';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { HEALTH_ROUTE } from '@watthood/shared';
import { inspectStagingIndexes, verifySchemaPlan } from './stagingIndexes.js';
import { startupPolicy } from './stagingPolicy.js';

// Return only fixed diagnostic labels. Raw driver errors may contain private connection details.
export class HealthConnectionError extends Error {
  constructor(phase,reason,retryable = false) {
    super('Health database check failed');
    this.phase = phase;
    this.reason = reason;
    this.retryable = retryable;
  }
}

function connectionFailure(phase,error) {
  if (error instanceof HealthConnectionError) return error;
  const failures = [error,error?.cause];
  if (error?.reason?.servers instanceof Map) {
    for (const server of error.reason.servers.values()) failures.push(server?.error,server?.error?.cause);
  }
  const has = (...codes) => failures.some(item => item && codes.includes(item.code));
  // A provider rejection alone does not identify an authentication failure.
  for (const [code,label] of [[18,'authentication failed'],[13,'access denied'],[8000,'Atlas request rejected']]) {
    if (has(code)) return Object.assign(new HealthConnectionError(phase,label),{code});
  }
  if (has('ERR_TLS_CERT_ALTNAME_INVALID','UNABLE_TO_VERIFY_LEAF_SIGNATURE','CERT_HAS_EXPIRED',
    'SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','DEPTH_ZERO_SELF_SIGNED_CERT')) {
    return new HealthConnectionError(phase,'TLS certificate validation');
  }
  if (has('EAI_AGAIN','ESERVFAIL','ENOTFOUND','EREFUSED','ETIMEOUT')) {
    return new HealthConnectionError(phase,'DNS resolution',true);
  }
  if (has('ECONNRESET','ETIMEDOUT','ECONNREFUSED','EHOSTUNREACH','ENETUNREACH',6,7,89,9001) ||
      failures.some(item => ['MongoNetworkError','MongoNetworkTimeoutError'].includes(item?.name))) {
    return new HealthConnectionError(phase,'network unavailable',true);
  }
  if (has(91,189,10107,11600,11602,13435,13436) ||
      ['MongoServerSelectionError','MongooseServerSelectionError'].includes(error?.name)) {
    return new HealthConnectionError(phase,'server selection or primary unavailable',true);
  }
  if (error?.name === 'MongoParseError') return new HealthConnectionError(phase,'invalid connection settings');
  const failure = new HealthConnectionError(phase,'database operation rejected');
  if (Number.isSafeInteger(error?.code)) failure.code = error.code;
  return failure;
}

export async function connectHealthDatabase(uri, dbName, tls) {
  if (mongoose.connection.readyState !== 0) throw new Error('Expected a disconnected database');
  // Override schema initialization before opening the connection. No migration is run here.
  mongoose.set('autoCreate',false);
  mongoose.set('autoIndex',false);
  let phase = 'connect';
  try {
    await mongoose.connect(uri,{
      dbName,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000,
      ...(tls ? {tls:true} : {})
    });
    const db = mongoose.connection.db;
    if (db?.databaseName !== dbName) throw new HealthConnectionError('target','unexpected database');
    phase = 'hello';
    const hello = await db.admin().command({hello:1});
    if (!hello.setName) throw new HealthConnectionError(phase,'replica set required');
    if (hello.isWritablePrimary !== true) throw new HealthConnectionError(phase,'primary unavailable',true);
    phase = 'ping';
    await db.command({ping:1});
  } catch (error) {
    try { await mongoose.disconnect(); }
    catch { throw new HealthConnectionError('disconnect','connection cleanup failed'); }
    throw connectionFailure(phase,error);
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
