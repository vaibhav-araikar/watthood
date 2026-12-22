// Fixed in-memory rehearsal. No backup file, external input, MongoDB client or application model.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {isDeepStrictEqual as equal} from 'node:util';
import {checkPlan} from './stagingHost.mjs';
import {compareIndexes,indexPlan} from '../backend/src/config/stagingIndexes.js';

const planBytes=readFileSync(new URL('../backend/src/config/stagingIndexPlan.json',import.meta.url));
const counts=checkPlan(planBytes);
const plan=indexPlan();
const names=Object.keys(plan);
const maxBytes=64*1024;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function requireOk(ok){if(!ok)throw new Error('Synthetic recovery rejected');}
requireOk(equal(plan,JSON.parse(planBytes.toString('utf8'))));

// Deliberately abbreviated stand-ins, unsuitable for inserting into a database.
const sample={
  chargers:[{id:'c1'}],
  bookings:[{id:'b1',chargerId:'c1',revision:4,slots:[0,1]}],
  bookingSlots:[{bookingId:'b1',chargerId:'c1',startsAt:0},{bookingId:'b1',chargerId:'c1',startsAt:1}],
  chargingSessions:[{id:'s1',bookingId:'b1',chargerId:'c1',status:'disputed'}],
  meterReadings:[{sessionId:'s1',readingType:'initial',verificationStatus:'verified',reading:0}],
  meterEvidence:[{sessionId:'s1',externalObject:'unverified'}],
  notificationOutbox:[{bookingId:'b1',revision:4,state:'held'}]
};

function expected(){
  return {
    format:'watthood.synthetic.1',
    collections:names.map(name=>({
      name,indexes:[{name:'_id_',key:{_id:1}},...plan[name]],rows:sample[name]??[]
    }))
  };
}
export function makePacket(){
  const bytes=gzipSync(Buffer.from(JSON.stringify(expected())));
  // Kept separately by the caller for this drill. A digest alone does not prove origin.
  return {bytes,digest:hash(bytes)};
}

function reconcile(records){
  const [booking]=records.get('bookings');
  const [session]=records.get('chargingSessions');
  const slots=records.get('bookingSlots');
  requireOk(session.status==='disputed' && session.bookingId===booking.id &&
    session.chargerId===booking.chargerId && records.get('chargers')[0].id===booking.chargerId);
  requireOk(slots.length===booking.slots.length && slots.every(row=>
    row.bookingId===booking.id && row.chargerId===booking.chargerId));
  requireOk(new Set(slots.map(row=>row.startsAt)).size===slots.length &&
    booking.slots.every(start=>slots.some(row=>row.startsAt===start)));
  const [reading]=records.get('meterReadings');
  const [evidence]=records.get('meterEvidence');
  requireOk(reading.sessionId===session.id && evidence.sessionId===session.id &&
    evidence.externalObject==='unverified');
  const [notice]=records.get('notificationOutbox');
  requireOk(notice.bookingId===booking.id && notice.revision===booking.revision && notice.state==='held');
  // Never release slots on a zero reading or replay the outbox.
  return slots.length;
}

function unpack(bytes,digest,interruptAfter){
  requireOk(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=maxBytes && hash(bytes)===digest);
  const raw=gunzipSync(bytes,{maxOutputLength:maxBytes});
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  requireOk(Buffer.from(JSON.stringify(data)).equals(raw));
  requireOk(data.format==='watthood.synthetic.1' && Array.isArray(data.collections) &&
    data.collections.length===counts.collections);
  const records=new Map();
  let secondary=0,rows=0;
  for(const item of data.collections){
    const {name,indexes}=item;
    requireOk(names.includes(name) && !records.has(name) && Array.isArray(indexes) && Array.isArray(item.rows));
    const result=compareIndexes(name,{name,type:'collection',options:{}},indexes);
    requireOk(result.status==='ready');
    records.set(name,item.rows);
    secondary+=indexes.length-1;
    rows+=item.rows.length;
    requireOk(records.size!==interruptAfter);
  }
  requireOk(secondary===counts.indexes && names.every(name=>records.has(name)));
  const heldSlots=reconcile(records);
  // Require the exact reviewed fixture as well as structural checks, even with a fresh checksum.
  requireOk(equal(data,expected()));
  return Object.freeze({collections:records.size,secondary,rows,heldSlots,
    externalEvidence:'unverified',outbox:'held',workers:'off',release:'HOLD'});
}

export function newTarget(){
  // A single-use in-memory destination. No caller-provided path or namespace.
  let state='empty',summary=null;
  return Object.freeze({
    get state(){return state;},
    get summary(){return summary;},
    restore(packet,interruptAfter=null){
      requireOk(state==='empty');
      state='checking';
      try{
        requireOk(interruptAfter===null || (Number.isInteger(interruptAfter) &&
          interruptAfter>=1 && interruptAfter<=counts.collections));
        summary=unpack(packet.bytes,packet.digest,interruptAfter);
        state='verified-synthetic';
        return summary;
      }catch{
        state='quarantined';
        throw new Error('Synthetic recovery rejected');
      }
    }
  });
}

export function rehearse(){
  const {bytes,digest}=makePacket();
  const damaged=Buffer.from(bytes);
  damaged[Math.floor(damaged.length/2)]^=1;
  for(const [data,cut] of [[damaged,null],[bytes,3]]){
    const target=newTarget();
    try {target.restore({bytes:data,digest},cut);} catch { /* State checked below. */ }
    requireOk(target.state==='quarantined' && target.summary===null);
  }
  return newTarget().restore({bytes,digest});
}
