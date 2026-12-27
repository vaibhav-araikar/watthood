import test from 'node:test';
import assert from 'node:assert/strict';
import {certificate} from './verify-staging-routing.mjs';
import {rehearsalSession,openAccess} from './stagingAccess.mjs';
import {drill} from './stagingAccessDrill.mjs';

const owner=Symbol('owner');
const fixture=()=>{
  let time=10,closed=0;
  const alarms=[];
  const session=rehearsalSession(owner,()=>closed++,{
    now:()=>time,schedule(fn){alarms.push(fn);return fn;},cancel(){}
  });
  return {...session,alarms,advance:n=>{time+=n;},count:()=>closed};
};
test('owner is an in-process test capability',()=>{
  for(const id of ['owner',null,{},undefined])assert.throws(()=>rehearsalSession(id,()=>{}));
});
test('starts closed and ignores missing authorization',()=>{
  const s=fixture();
  assert.equal(s.accepts(),false);
  assert.equal(s.accepts(['Bearer '+'0'.repeat(64)]),false);
  assert.equal(s.revoke(),false);
});
test('matching text or a different symbol cannot grant access',()=>{
  const s=fixture();
  for(const id of ['owner',Symbol('owner'),null,{}])assert.throws(()=>s.grant(id,1000));
  assert.equal(s.alarms.length,0);
});
test('bounded positive lease required',()=>{
  for(const n of [0,-1,0.1,120001,Infinity,NaN,{},'1000',undefined])assert.throws(()=>fixture().grant(owner,n));
});
test('exactly one matching authorization header required',()=>{
  const s=fixture(),a=s.grant(owner,2000);
  assert.equal(s.accepts([a]),true);
  for(const bad of [a,[],[a,a],[a,'other'],[a+' '],[a.slice(7)],['Basic '+a.slice(7)],['Bearer '+'f'.repeat(64)],[null]])
    assert.equal(s.accepts(bad),false);
});
test('no silent replacement of a live grant',()=>{
  const s=fixture(),a=s.grant(owner,1000);
  assert.throws(()=>s.grant(owner,1000));
  assert.ok(s.accepts([a]));
});
test('revoking twice invalidates once',()=>{
  const s=fixture(),a=s.grant(owner,500);
  assert.ok(s.revoke());
  assert.ok(!s.revoke() && !s.accepts([a]));
  assert.equal(s.count(),1);
});
test('a new grant cannot restore an older one',()=>{
  const s=fixture(),a=s.grant(owner,500);
  s.revoke();
  const b=s.grant(owner,500);
  assert.ok(!s.accepts([a]) && s.accepts([b]));
});
test('request at the deadline is refused even before timer delivery',()=>{
  const s=fixture(),a=s.grant(owner,1000);
  s.advance(999);assert.ok(s.accepts([a]));
  s.advance(1);assert.ok(!s.accepts([a]));
  assert.equal(s.count(),1);
});
test('timer revokes idle sessions without another request',()=>{
  const s=fixture(),a=s.grant(owner,1000);
  s.advance(1000);s.alarms[0]();
  assert.ok(!s.accepts([a]));assert.equal(s.count(),1);
});
test('a stale timer cannot close a later grant',()=>{
  const s=fixture();
  s.grant(owner,10);s.revoke();
  const b=s.grant(owner,1000);
  s.alarms[0]();
  assert.ok(s.accepts([b]));assert.equal(s.count(),1);
});
test('unusable clock cannot authorize requests',()=>{
  const s=fixture(),a=s.grant(owner,1000);
  s.advance(NaN);assert.ok(!s.accepts([a]));
  assert.throws(()=>s.grant(owner,1000));
});
test('stop is final and idempotent with or without a grant',()=>{
  for(const grant of [false,true]){
    const s=fixture(),a=grant?s.grant(owner,500):'';
    s.stop();s.stop();
    assert.equal(s.count(),1);assert.equal(s.accepts([a]),false);
    assert.throws(()=>s.grant(owner,10));
  }
});
test('native timer also triggers a disconnect',{timeout:10000},async()=>{
  const closed=Promise.withResolvers();
  const s=rehearsalSession(owner,closed.resolve);
  const a=s.grant(owner,25);
  await closed.promise;
  assert.ok(!s.accepts([a]));
});
test('incomplete site pair refused before listening',async()=>{
  await assert.rejects(openAccess({owner,tls:{},sites:[new Map()]}),/fixtures/);
});
test('both HTTPS origins require an active grant and close on revoke, expiry and stop',{timeout:75000},async()=>{
  const sites=['customer','admin'].map(name=>new Map([
    ['index.html',Buffer.from('<title>'+name+'</title>')],
    ['assets/'+name+'-00000001.js',Buffer.from('/* '+name+' */')]
  ]));
  const results=await drill(certificate('package'),sites);
  assert.deepEqual(results,{files:4,revoked:2,expired:2,stopped:3,restartDenied:true,closed:2});
});
