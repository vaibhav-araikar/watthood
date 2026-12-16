import test from 'node:test';
import assert from 'node:assert/strict';
import {processExpirationCandidates,expirationFilter} from '../src/utils/expirationBatch.js';
const date=new Date('2026-01-01');
const rows=[1,2,3].map(n=>({_id:String(n).padStart(24,'0'),responseDeadline:date}));
test('Expiration continues after individual transaction failure',async()=>{
  const seen=[];const result=await processExpirationCandidates(rows,async r=>{seen.push(r._id);if(r===rows[1])throw Error('private');return true;},3);
  assert.equal(result.expired,2);assert.equal(result.failed,1);assert.equal(result.examined,3);assert.deepEqual(seen,rows.map(r=>r._id));
});
test('Concurrent no-op is neither expired nor failed',async()=>{assert.deepEqual(await processExpirationCandidates(rows,async()=>false,4),{examined:3,expired:0,failed:0,nextCursor:null});});
test('Full failed batch advances cursor',async()=>{const r=await processExpirationCandidates(rows,async()=>{throw Error('private');},3);assert.equal(r.failed,3);assert.deepEqual(r.nextCursor,{responseDeadline:date,id:rows[2]._id});});
test('Short or empty batch wraps cursor',async()=>{for(const batch of [[],rows])assert.equal((await processExpirationCandidates(batch,async()=>true,4)).nextCursor,null);});
test('Expiration query uses stable deadline and ID ordering',()=>{const f=expirationFilter(date,{responseDeadline:date,id:rows[0]._id});assert.equal(f.status,'requested');assert.equal(f.responseDeadline.$lte,date);assert.equal(f.$or[0].responseDeadline.$gt,date);assert.equal(f.$or[1]._id.$gt,rows[0]._id);});
test('Reject malformed internal cursor',()=>{for(const c of [{},{responseDeadline:'bad',id:rows[0]._id},{responseDeadline:date,id:'bad'}])assert.throws(()=>expirationFilter(date,c),TypeError);});
