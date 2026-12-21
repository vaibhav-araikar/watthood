import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm, access } from 'node:fs/promises';
import { basename, dirname, join, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import express from 'express';
import mongoose from 'mongoose';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import Notification from '../src/models/notification.model.js';
import Receipt from '../src/models/bookingReconciliation.model.js';
import { Dispute } from '../src/models/dispute.model.js';
import { bookingSlots,SLOT_MS } from '../src/utils/booking.js';
import { scanKey } from '../src/utils/bookingReconciliation.js';
import { startTestReconciliationWorker as start } from '../src/services/reconciliationWorker.service.js';
import { processBookingNotifications } from '../src/services/notificationDelivery.service.js';
import { runRecoveryChecks } from './recoveryBrowserChecks.mjs';

const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const name = 'wh_test_reconcile_'+hex(8);
const [assets,browser] = process.argv.slice(2);
const uri = process.env.WATTHOOD_TEST_MONGO_URI;
const local = express();
const sessions = new Map();
const participants = ['driver','host'].map((role,i) => ({
  role,userId:oid(),email:role+'@example.test',phone:'+91900000000'+(i+1),password:'WhTest!'+hex(16)
}));
const steps = ['setup','login','bell','inbox','inbox-layout','read','reservation','reservation-layout',
  'charging','charging-layout','refresh','passed'];
let stage = 'environment',owned,origin,server,worker,bookingId;
const env = process.env;
const flags = ['BOOKING_RECONCILIATION_TEST_ENABLED','RECONCILIATION_WORKER_TEST_ENABLED'];
const apiFlags = ['BOOKING_API_TEST_ENABLED','CHARGING_API_TEST_ENABLED','ADMIN_AUTH_ENABLED'];
const previous = new Map(Object.entries(env));
for (const key of [...flags,...apiFlags,'WATTHOOD_TEST_MONGO_URI','MONGODB_URI','RESEND_API_KEY',
  'EMAIL_FROM','GMAIL_USER','GMAIL_APP_PASSWORD']) delete env[key];

function mount(app) {
  local.disable('x-powered-by');
  local.use((req,res,next) => {
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'"});
    if (req.get('host') !== new URL(origin).host || (req.get('origin') && req.get('origin') !== origin) ||
      (req.method !== 'GET' && req.get('origin') !== origin)) return res.sendStatus(403);
    next();
  });
  local.get('/__recovery/runner',(_req,res) => res.type('html').send(
    '<!doctype html><title>WattHood recovery verification</title><iframe width="1280" height="900" title="WattHood"></iframe><script src="/__recovery/checks.js"></script>'));
  local.get('/__recovery/checks.js',(_req,res) => res.type('js').send('('+runRecoveryChecks.toString()+')()'));
  local.post('/__recovery/:action',express.json({limit:256}),(req,res) => {
    const key = req.get('X-Test-Ticket');
    const run = sessions.get(key);
    if (!run) return res.sendStatus(403);
    if (req.params.action === 'claim' && !run.claimed) {
      run.claimed = true;
      const {role,email,password} = run.actor;
      return res.json({role,email,password,id:bookingId});
    }
    if (req.params.action === 'finish' && run.claimed && steps.includes(req.body?.step)) {
      sessions.delete(key);
      res.once('finish',() => run.result.resolve(req.body.step));
      return res.json({ok:true});
    }
    res.sendStatus(409);
  });
  local.use('/assets',express.static(join(assets,'assets'),{index:false,redirect:false}));
  local.use((req,res,next) => {
    const path = req.path;
    if (req.method === 'GET' && ['/', '/login','/notifications','/host/bookings','/bookings/'+bookingId,
      '/bookings/'+bookingId+'/charging','/host/bookings/'+bookingId+'/charging'].includes(path)) {
      return res.sendFile(join(assets,'index.html'));
    }
    const allowed = (req.method === 'GET' && ['/api/v1/health','/api/v1/auth/me','/api/v1/auth/account-preferences',
      '/api/v1/notifications','/api/v1/notifications/unread-count','/api/v1/bookings','/api/v1/bookings/'+bookingId,
      '/api/v1/charging-sessions/by-booking/'+bookingId].includes(path)) ||
      (req.method === 'POST' && ['/api/v1/auth/login','/api/v1/auth/refresh'].includes(path)) ||
      (req.method === 'PATCH' && /^\/api\/v1\/notifications\/[a-f0-9]{24}\/read$/.test(path));
    if (!allowed) return res.sendStatus(404);
    next();
  });
  local.use(app);
  local.use((_error,_req,res,_next) => res.sendStatus(400));
}

async function runProfile(actor) {
  const profile = await mkdtemp(join(tmpdir(),'wh-recovery-profile-'));
  const key = hex(32),result = Promise.withResolvers();
  sessions.set(key,{actor,result,claimed:false});
  let child,timeout,closed;
  try {
    // Never send the database URI, authentication secrets or application .env to the browser.
    const childEnv = {};
    for (const k of ['SystemRoot','WINDIR','SystemDrive','PATH','HOME','USERPROFILE','APPDATA',
      'LOCALAPPDATA','ProgramFiles','ProgramFiles(x86)','TEMP','TMP','TMPDIR','LANG','LD_LIBRARY_PATH']) {
      if (env[k]) childEnv[k] = env[k];
    }
    child = spawn(browser,['--headless','--no-first-run','--no-default-browser-check',
      '--disable-background-networking','--disable-background-mode','--disable-component-update','--disable-sync','--disable-extensions','--disable-gpu',
      '--window-size=1440,1050','--user-data-dir='+profile,origin+'/__recovery/runner#'+key],
      {stdio:'ignore',windowsHide:true,env:childEnv});
    closed = new Promise(resolve => child.once('close',resolve));
    const outcome = await Promise.race([result.promise,
      new Promise(resolve => child.once('error',() => resolve('launch'))),
      closed.then(() => 'browser-exit'),
      new Promise(resolve => { timeout = setTimeout(() => resolve('timeout'),150000); })]);
    stage = actor.role+' browser / '+outcome;
    assert.equal(outcome,'passed');
  } finally {
    clearTimeout(timeout);
    sessions.delete(key);
    if (child?.pid && child.exitCode === null && !child.signalCode) child.kill();
    if (closed) await closed;
    await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  }
}

try {
  assert.equal(env.NODE_ENV,'test');
  assert.match(uri,/^mongodb(\+srv)?:\/\//);
  assert.ok(isAbsolute(browser) && isAbsolute(assets));
  await access(browser);
  assert.ok(['chrome.exe','msedge.exe','chromium','chrome','google-chrome','chromium-browser'].includes(basename(browser).toLowerCase()));
  assert.equal(dirname(await realpath(assets)),await realpath(tmpdir()));
  assert.match(basename(assets),/^WattHood-RecoveryUI-[a-f0-9]{32}$/);
  await access(join(assets,'index.html'));
  stage = 'database isolation';
  await mongoose.connect(uri,{ dbName:name,autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,name);
  assert.match(name,/^wh_test_reconcile_[a-f0-9]{16}$/);
  const hello = await db.command({hello:1});
  assert.ok(hello.setName && hello.isWritablePrimary);
  assert.equal((await db.listCollections().toArray()).length,0);
  owned = db;
  stage = 'fixture';
  const { hashPassword } = await import('../src/utils/password.js');
  for (const model of [Booking,BookingSlot,ChargingSession,NotificationOutbox,Notification,Receipt,Dispute,
    mongoose.model('User'),mongoose.model('Host'),mongoose.model('Charger'),mongoose.model('AuthSession'),
    mongoose.model('MeterReading'),mongoose.model('MeterEvidence'),mongoose.model('ChargingAuthorization'),
    mongoose.model('NotificationPreference')]) {
    await model.createCollection();
    await model.createIndexes();
  }
  await Booking.collection.createIndex({...scanKey});
  await Dispute.collection.createIndex({bookingId:1});
  const now = new Date(),hostId = oid(),chargerId = oid(),vehicleId = oid();
  for (const a of participants) {
    await mongoose.model('User').collection.insertOne({_id:a.userId,name:'Synthetic '+a.role,
      role:a.role === 'driver' ? 'driver' : 'verified_host',accountStatus:'active',email:a.email,
      phone:a.phone,emailVerifiedAt:now,passwordHash:await hashPassword(a.password),createdAt:now,updatedAt:now,__v:0});
  }
  await mongoose.model('Host').collection.insertOne({_id:hostId,userId:participants[1].userId,status:'approved',__v:0});
  await mongoose.model('Charger').collection.insertOne({_id:chargerId,hostId,status:'approved',
    availabilityStatus:'available',archivedAt:null,__v:0});
  const endsAt = new Date(Math.floor(+now/SLOT_MS)*SLOT_MS-SLOT_MS);
  const startsAt = new Date(+endsAt-2*SLOT_MS);
  const links = {driverId:participants[0].userId,hostId,chargerId,vehicleId,powerKW:7.4,pricePerKWhPaise:1000};
  const b = await Booking.create({...links,startsAt,endsAt,status:'confirmed',revision:1,
    responseDeadline:new Date(+startsAt-60000),idempotencyKey:hex(16),connector:'type2'});
  bookingId = b.id;
  await BookingSlot.insertMany(bookingSlots(startsAt,endsAt).map(time => ({bookingId,chargerId,startsAt:time})));
  await ChargingSession.create({...links,bookingId,checkedInAt:startsAt,status:'checked_in'});
  for (const key of flags) env[key] = 'true';
  worker = start({maxPasses:1});
  const summary = await worker.done;
  assert.equal(summary.released,1);
  assert.equal(summary.failed+summary.scanErrors,0);
  for (const key of flags) delete env[key];

  stage = 'loopback server';
  server = local.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin = 'http://127.0.0.1:'+server.address().port;
  Object.assign(env,{NODE_ENV:'development',CORS_ORIGINS:origin,JWT_ACCESS_SECRET:hex(32),OTP_HASH_SECRET:hex(32),
    CHARGING_AUTH_TEST_KEY:hex(32),BOOKING_API_TEST_ENABLED:'true',CHARGING_API_TEST_ENABLED:'true',
    OTP_DELIVERY_MODE:'disabled',ADMIN_AUTH_ENABLED:'false'});
  const {default:app} = await import('../src/app.js');
  mount(app);
  assert.deepEqual(await processBookingNotifications(),{processed:1,failed:0});
  assert.equal(await Notification.countDocuments({readAt:null}),2);
  for (const [path,headers,expected] of [
    ['/__recovery/claim',{Origin:origin},403],['/__recovery/claim',{Origin:'http://invalid.test'},403],
    ['/api/v1/auth/register',{Origin:origin},404],['/api/v1/bookings/'+bookingId+'/check-in',{Origin:origin},404]
  ]) {
    const response = await fetch(origin+path,{method:'POST',headers,signal:AbortSignal.timeout(10000)});
    assert.equal(response.status,expected);
    await response.body.cancel();
  }
  console.log('PASS: Isolated cancellation, two unread notifications and restricted loopback routes');
  for (const actor of participants) {
    stage = actor.role+' browser startup';
    await runProfile(actor);
    const read = await Notification.findOne({recipientId:actor.userId,bookingId,audience:actor.role}).lean();
    assert.ok(read?.readAt instanceof Date);
    if (actor.role === 'driver') assert.equal(await Notification.countDocuments({readAt:null}),1);
    console.log('PASS: '+actor.role+' sign-in, read filter, booking link, cancelled session and reload at desktop and mobile widths');
  }
  stage = 'persistent state and revocation';
  assert.equal(await BookingSlot.countDocuments({bookingId}),0);
  assert.equal((await Booking.findById(bookingId).lean()).status,'cancelled');
  assert.equal((await ChargingSession.findOne({bookingId}).lean()).status,'cancelled');
  assert.equal(await Receipt.countDocuments(),1);
  assert.equal(await NotificationOutbox.countDocuments({state:'processed'}),1);
  assert.equal(await Notification.countDocuments({bookingId,readAt:{$type:'date'}}),2);
  const logins = mongoose.model('AuthSession');
  for (const actor of participants) {
    const revoked = await logins.updateMany({userId:actor.userId,revokedAt:null},{$set:{revokedAt:new Date()}});
    assert.ok(revoked.modifiedCount >= 1);
  }
  assert.equal(await logins.countDocuments({revokedAt:null}),0);
  console.log('PASS: Two private read receipts, no duplicate cancellation and both synthetic logins revoked');
} catch (error) {
  console.error('FAIL: Recovery browser at '+stage+' ('+error.name+')');
  process.exitCode = 1;
} finally {
  await worker?.stop();
  if (server?.listening) {
    const closed = once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  for (const key of Object.keys(env)) if (!previous.has(key)) delete env[key];
  for (const [key,value] of previous) if (env[key] !== value) env[key] = value;
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary recovery browser database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
