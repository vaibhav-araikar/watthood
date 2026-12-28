import {randomUUID} from 'node:crypto';
import {checkTab,fail,frameBytes,validateCommand} from './bookingPrivacy.js';

// A development relay in one Node process. One pending frame per direction,
// no file or database recording. Exchange is synchronous after authorization.
export function createVoiceRelay(now=Date.now) {
  const calls = new Map();
  const clear = (call,role) => {
    call.frames[role]?.bytes.fill(0);
    delete call.frames[role];
  };
  function close(id) {
    const call = calls.get(id);
    if (!call) return;
    clear(call,'driver'); clear(call,'host');
    calls.delete(id);
  }
  function sweep() {
    const time = now();
    for (const [id,call] of calls) {
      if (time>=call.until || (call.active && Object.values(call.seats).some(s=>s.expires<=time))) {
        close(id); continue;
      }
      for (const r of ['driver','host']) if (call.frames[r]?.expires<=time) clear(call,r);
    }
  }
  const same = (a,b) => a && a.tab===b.tab && a.session===b.session && a.user===b.user;
  function handle(ctx,command=null) {
    sweep();
    const {id,role,voice,tab,session,user,binding,recipient} = ctx;
    checkTab(tab);
    if (!['driver','host'].includes(role)) fail();
    let call = calls.get(id);
    if (!voice || (call && call.binding!==binding)) { close(id); call=null; }
    if (!voice) {
      if (command) fail(409);
      return {state:'off'};
    }
    if(call && call.from!==role && call.recipient && call.recipient!==user)fail(403);
    const me = {tab,session,user,expires:now()+30000};
    if (command) {
      validateCommand(command);
      if (command.action==='ring') {
        if (call || calls.size>=32 || user===recipient) fail(409);
        // A booking can only ring the opposite participant. Do not reveal
        // whether a collision is an active call, an unanswered ring or a race.
        if(recipient)for(const entry of calls.values()){
          if([entry.recipient,entry.seats[entry.from].user].some(v=>v===user||v===recipient))fail(409);
        }
        call={recipient,id:randomUUID(),from:role,seats:{[role]:me},binding,active:false,until:now()+30000,frames:{}};
        calls.set(id,call);
      } else {
        if (!call || call.id!==command.callId) fail(409);
        if (command.action==='hangup') {
          if (!same(call.seats[role],me)) fail(403);
          close(id);call=null;
        } else {
          if (call.active || call.from===role || !['accept','decline'].includes(command.action)) fail(409);
          if (command.action==='decline') { close(id);call=null; }
          else {
            call.seats[role]=me;
            call.seats[call.from].expires=now()+30000;
            call.active=true;call.until=Number.MAX_SAFE_INTEGER;
          }
        }
      }
    }
    if (!call) return {state:'idle'};
    if (!call.active && call.from!==role) return {state:'incoming',id:call.id};
    if (!same(call.seats[role],me)) return {state:'busy'};
    return {state:call.active?'accepted':'outgoing',id:call.id};
  }
  function exchange(ctx,callId,bytes) {
    if (!Buffer.isBuffer(bytes) || bytes.length!==frameBytes) fail(400);
    const info=handle(ctx),call=calls.get(ctx.id);
    if (info.state!=='accepted' || info.id!==callId || !call) fail(403);
    const role=ctx.role, other=role==='driver'?'host':'driver';
    const t=now();
    call.seats[role].expires=t+5000;
    clear(call,role);
    call.frames[role]={bytes:Buffer.from(bytes),expires:t+1100};
    const response=call.frames[other];
    if (!response) return null;
    delete call.frames[other];
    return response.bytes;
  }
  function peer(id,callId,userId) {
    sweep();
    const call=calls.get(id);
    if (!call?.active || call.id!==callId) fail(403);
    const {driver,host}=call.seats;
    const other=driver.user===String(userId)?host:host.user===String(userId)?driver:null;
    if (!other) fail(403);
    return {user:other.user,session:other.session};
  }
  function closeIfCurrent(id,callId) {
    if (calls.get(id)?.id===callId) close(id);
  }
  // Internal lookup only. No phone, name or user-specified address is used.
  function incoming(user){
    sweep();
    for(const [id,call] of calls){
      if(!call.active && call.recipient && call.recipient===user){
        const caller=call.seats[call.from];
        return {id,callId:call.id,caller:caller.user,session:caller.session,until:call.until};
      }
    }
    return null;
  }
  return {handle,exchange,close,sweep,peer,closeIfCurrent,incoming};
}

export const bookingVoice = createVoiceRelay();
