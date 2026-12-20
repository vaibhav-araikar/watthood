import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { auditEnabled, auditQuery, auditPage, auditSources, sourceLimit } from '../src/utils/adminAuditTimeline.js';
import Access from '../src/models/adminAuditAccess.model.js';
import { directories } from '../src/utils/adminDirectory.js';

const id = () => new mongoose.Types.ObjectId();
const db = 'wh_test_audit_' + 'a'.repeat(20);
const now = Date.parse('2026-12-20T10:00:00Z');
const actor = id(), login = id(), subject = id();
const binding = [db, String(actor), String(login)];
const query = (input = {}) => auditQuery(input, binding, now);
const empty = () => Object.fromEntries(Object.keys(auditSources).map(k => [k,[]]));
const page = (rows, input) => auditPage(rows, db, binding, query(input));
const event = (ms = 0, adminId = actor) => ({ _id: id(), adminId, sessionId: login,
  action: 'charger.evidence_view', createdAt: new Date(now - ms), targetType: 'charger', targetId: subject });
const checkStatus = status => e => e.status === status && e.message === 'Audit timeline unavailable';

test('Audit access requires the exact test gate and random database prefix', () => {
  const env = { NODE_ENV: 'test', ADMIN_AUDIT_TEST_ENABLED: 'true' };
  assert.ok(auditEnabled(env, db));
  for (const name of ['test','watthood_dev',db + '0',db.toUpperCase(),undefined]) assert.ok(!auditEnabled(env, name));
  for (const mode of ['development','production','']) assert.ok(!auditEnabled({ ...env, NODE_ENV: mode }, db));
  assert.ok(!auditEnabled({ ...env, ADMIN_AUDIT_TEST_ENABLED: true }, db));
});
test('Default is 20 events from the last day and an empty feed has no continuation', () => {
  assert.deepEqual(query(), { area: 'all', hours: 24, limit: 20, until: now, offset: 0 });
  assert.equal(page(empty()).nextCursor, null);
});
test('Reject unknown, unbounded and structured query parameters', () => {
  for (const input of [null, [], { area: 'private' }, { hours: '1' }, { limit: 0 }, { limit: 51 },
    { limit: 1.3 }, { limit: undefined }, { area: { $ne: null } }, { adminId: actor },
    { cursor: 'x' }, { cursor: 'x'.repeat(999) }, { cursor: 'a', limit: 1 }]) {
    assert.throws(() => query(input), checkStatus(400));
  }
});
test('Map all existing admin actions and retain only the display fields', () => {
  const data = empty();
  for (const action of directories.audit.statuses) {
    const row = { ...event(), action, reason: 'private', verificationReference: 'private' };
    if (action.startsWith('admin.')) { delete row.targetId; delete row.targetType; }
    else if (!action.startsWith('charger.')) row.targetType = 'user';
    data.adminAuditLogs.push(row);
  }
  const output = page(data);
  assert.equal(output.total, directories.audit.statuses.length);
  for (const item of output.items) assert.deepEqual(Object.keys(item).sort(),
    ['action','actor','area','at','event','rapidReadActor','target']);
  const text = JSON.stringify(output);
  for (const value of [actor,login,subject,'private','sessionId','reason']) assert.ok(!text.includes(String(value)));
});
test('Scope actor, target and event references separately across test databases', () => {
  const data = empty();
  data.adminAuditLogs.push({ ...event(), _id: actor, targetId: actor }, { ...event(), targetId: actor });
  const result = page(data);
  const [first, second] = result.items;
  assert.equal(first.actor, second.actor);
  assert.equal(first.target, second.target);
  assert.notEqual(first.actor, first.target);
  assert.notEqual(first.event, second.event);
  assert.notEqual(first.actor, auditPage(data, db.replace('aaa','bbb'), binding, query()).items[0].actor);
});
test('Exclude participant reports and reject an unexpected admin action', () => {
  const data = empty();
  data.reviewEvents.push({ actorType: 'recipient', action: 'report' });
  assert.equal(page(data).total, 0);
  data.adminAuditLogs.push({ ...event(), action: 'private' });
  assert.throws(() => page(data), checkStatus(409));
});
test('Respect inclusive time boundaries and ignore future activity', () => {
  const data = empty();
  data.adminAuditLogs = [-1,0,3600000,3600001].map(ms => event(ms));
  assert.equal(page(data,{ hours: 1 }).total, 2);
  assert.equal(page(data,{ hours: 168 }).total, 3);
});
test('A five-read signal spans ten minutes including both endpoints', () => {
  const data = empty();
  data.adminAuditLogs = [0,1,2,3,600000].map(ms => event(ms));
  assert.equal(page(data).signals.rapidReadActors, 1);
  data.adminAuditLogs[4] = event(600001);
  assert.equal(page(data).signals.rapidReadActors, 0);
});
test('Separate reviewers and count suspensions without treating them as evidence reads', () => {
  const data = empty();
  data.adminAuditLogs = [event(),event(),event(),event(),event(0,id()),{ ...event(), action: 'charger.suspend' }];
  assert.deepEqual(page(data).signals, { rapidReadActors: 0, sensitiveReads: 5, suspensions: 1 });
});
test('Monitoring covers all sources before pagination and area selection', () => {
  const data = empty();
  data.adminAuditLogs = [event(),event(),event(),event()];
  data.disputeEvidenceAccess.push({ _id: id(), actorId: actor, loginId: login, createdAt: new Date(now), caseId: subject });
  const result = page(data,{ area: 'disputes', limit: 1 });
  assert.equal(result.total, 1);
  assert.equal(result.items[0].rapidReadActor, true);
  assert.equal(result.signals.sensitiveReads, 5);
});
test('Stable ordering for simultaneous events even when source order changes', () => {
  const data = empty();
  data.adminAuditLogs = [event(),event(),event(),event(),event()];
  const all = page(data).items;
  const first = page(data,{ limit: 2 });
  data.adminAuditLogs.reverse();
  const second = page(data,{ cursor: first.nextCursor });
  const third = page(data,{ cursor: second.nextCursor });
  assert.deepEqual([...first.items,...second.items,...third.items],all);
  assert.equal(third.nextCursor,null);
});
test('Bind continuation to the same viewer, database and login with a 15-minute lifetime', () => {
  const data = empty();
  data.adminAuditLogs = [event(),event()];
  const cursor = page(data,{ limit: 1 }).nextCursor;
  for (const other of [0,1,2]) {
    const changed = [...binding];
    changed[other] = 'different';
    assert.throws(() => auditQuery({ cursor },changed,now),checkStatus(400));
  }
  assert.throws(() => query({ cursor: (cursor[0] === 'a' ? 'b' : 'a') + cursor.slice(1) }),checkStatus(400));
  assert.throws(() => auditQuery({ cursor },binding,now + 900000),checkStatus(409));
});
test('Later events stay outside an existing snapshot and backfills require restart', () => {
  const data = empty();
  data.adminAuditLogs = [event(),event()];
  const cursor = page(data,{ limit: 1 }).nextCursor;
  data.adminAuditLogs.push(event(-1));
  assert.equal(page(data,{ cursor }).total,2);
  data.adminAuditLogs.push(event(100));
  assert.throws(() => page(data,{ cursor }),checkStatus(409));
});
test('No partial page for missing, duplicate, invalid or oversized records', () => {
  for (const mutate of [d => delete d.reviewInspections, d => d.adminAuditLogs.push(d.adminAuditLogs[0]),
    d => { d.adminAuditLogs[0].createdAt = new Date(NaN); }, d => { d.adminAuditLogs[0].targetType = 'user'; },
    d => { d.disputeSteps = Array(sourceLimit + 1); }]) {
    const data = empty();
    data.adminAuditLogs.push(event());
    mutate(data);
    assert.throws(() => page(data),checkStatus(409));
  }
});
test('Reader audit schema rejects extra fields and hides records during serialization', async () => {
  const item = { adminId: actor, sessionId: login, action: 'audit.timeline.read', area: 'all', hours: 1, continued: false, returned: 0 };
  const record = new Access(item);
  await record.validate();
  assert.equal(JSON.stringify(record),'{}');
  assert.throws(() => new Access({ ...item, token: 'private' }));
  await assert.rejects(new Access({ ...item, returned: 51 }).validate());
});
