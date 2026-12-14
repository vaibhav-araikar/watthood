import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHistoryQuery,historyCursor,historyFilter} from '../src/utils/bookingHistory.js';
test('History defaults',()=>assert.deepEqual(parseHistoryQuery({}),{as:'driver',status:undefined,limit:20,after:undefined}));
test('History validates host status filter',()=>assert.equal(parseHistoryQuery({as:'host',status:'confirmed',limit:'50'}).limit,50));
for(const query of [{as:'admin'},{status:'bad'},{limit:'51'},{limit:'0'},{limit:['1']},{driverId:'other'},{cursor:'bad'},{status:{$ne:'cancelled'}}]) test('Reject invalid history '+JSON.stringify(query),()=>assert.throws(()=>parseHistoryQuery(query),e=>e.status===400));
test('Cursor round trip and stable tie breaker',()=>{const createdAt=new Date('2026-01-01T00:00:00.000Z'),id='0123456789abcdef01234567';const q=parseHistoryQuery({cursor:historyCursor({createdAt,_id:id})});assert.deepEqual(q.after,{createdAt,id});assert.deepEqual(historyFilter(q,'owner'),{driverId:'owner',$or:[{createdAt:{$lt:createdAt}},{createdAt,_id:{$lt:id}}]});});
test('Host history scoped to owner',()=>assert.deepEqual(historyFilter(parseHistoryQuery({as:'host',status:'cancelled'}),'host'),{hostId:'host',status:'cancelled'}));
