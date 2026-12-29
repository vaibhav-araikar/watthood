import test from 'node:test';
import assert from 'node:assert/strict';
import {observeVisibleContact} from '../frontend/src/utils/bookingContact.js';

const idle={role:'driver',call:{state:'idle'}};
function setup(t,hidden=false){
  const doc=new EventTarget(),win=new EventTarget(),calls=[],views=[];
  doc.hidden=hidden;
  const controller=observeVisibleContact({id:'1'.repeat(24),role:'driver',doc,win,
    request(name,args,signal){
      const p=Promise.withResolvers();
      calls.push({name,...args,signal,...p});
      return p.promise;
    },render:v=>views.push(v)});
  t.after(()=>controller.dispose());
  return {controller,calls,views,visible(value){
    doc.hidden=!value;
    doc.dispatchEvent(new Event('visibilitychange'));
  },page:name=>win.dispatchEvent(new Event(name))};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('hidden mount waits for first visible event',t=>{
  const x=setup(t,true);
  assert.equal(x.calls.length,0);
  x.visible(true);x.visible(true);x.page('pageshow');
  assert.equal(x.calls.length,1);
  assert.equal(x.calls[0].command,undefined);
});
test('hide clears cached data, return checks the booking again',async t=>{
  const x=setup(t);
  x.calls[0].resolve(idle);await flush();
  assert.equal(x.views.at(-1).data,idle);
  x.visible(false);assert.deepEqual(x.views.at(-1),{});
  assert(x.calls[0].signal.aborted);
  x.visible(true);assert.equal(x.calls.length,2);
  assert.notEqual(x.calls[0].tab,x.calls[1].tab);
  x.calls[1].resolve({...idle,call:{state:'off'}});await flush();
  assert.equal(x.views.at(-1).data.call.state,'off');
});
test('late response cannot replace fresh data',async t=>{
  const x=setup(t);x.visible(false);x.visible(true);
  x.calls[1].resolve(idle);await flush();
  x.calls[0].resolve({...idle,chat:true});await flush();
  assert.equal(x.views.at(-1).data,idle);
});
test('page cache waits for both pageshow and visibility',t=>{
  const x=setup(t);
  x.page('pagehide');x.visible(true);
  assert.equal(x.calls.length,1);
  x.visible(false);x.page('pageshow');
  assert.equal(x.calls.length,1);
  x.visible(true);assert.equal(x.calls.length,2);
});
test('no command before recheck or after access denial',async t=>{
  const x=setup(t);const send=()=>x.controller.update({action:'send'});
  send();x.calls[0].reject(Error());await flush();send();
  assert.equal(x.calls.length,1);assert(x.views.at(-1).error);
});
for(const action of ['confirmEnd','send']){
  test(action+' works after return and is never automatically replayed',async t=>{
    const x=setup(t);
    x.visible(false);x.visible(true);
    x.calls[1].resolve({...idle,complete:true,chat:action==='send'});await flush();
    const command={action,sessionId:'example'};
    x.controller.update(command);x.controller.update(command);
    assert.equal(x.calls.length,3);assert.deepEqual(x.calls[2].command,command);
    x.visible(false);x.controller.update(command);x.visible(true);
    assert(x.calls[2].signal.aborted);assert.equal(x.calls.length,4);
    assert.equal(x.calls[3].command,undefined);
  });
}
test('panel cannot dial, answer or reconnect a call',async t=>{
  const x=setup(t);x.calls[0].resolve(idle);await flush();
  for(const action of ['ring','accept','hangup'])x.controller.update({action});
  x.page('pagehide');x.page('pageshow');
  assert.equal(x.calls.length,2);
  assert(x.calls.every(c=>c.name==='contact'&&!c.command));
});
test('dispose removes listeners and suppresses late rendering',async t=>{
  const x=setup(t);x.controller.dispose();x.controller.dispose();
  x.visible(false);x.visible(true);x.page('pageshow');
  x.calls[0].resolve(idle);await flush();
  assert.equal(x.calls.length,1);assert.equal(x.views.length,0);
});
