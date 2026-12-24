import test from 'node:test';
import assert from 'node:assert/strict';
import {route,customer,admin} from './stagingRouting.mjs';
import {monitor} from './stagingBrowser.mjs';
const key='assets/wh-jakarta-latin-Ab123456.woff2';
test('Both roots accept only the named hashed font route',()=>{
  for(const site of [customer,admin]){
    for(const sub of ['latin','latin-ext','vietnamese'])
      for(const method of ['GET','HEAD']){
        const file=key.replace('latin',sub);
        assert.equal(route(site,method,'/'+file),file);
      }
    for(const file of ['other-Ab123456.woff2','wh-jakarta-latin.woff2','wh-jakarta-latin-Ab123456.woff','../'+key])
      assert.equal(route(site,'GET','/assets/'+file),null);
    assert.equal(route(site,'POST','/'+key),null);
  }
});
test('Browser counts the two font origins separately',()=>{
  const m=monitor(55555);
  const hit=host=>m.accept({method:'Network.responseReceived',params:{type:'Font',response:{url:'https://'+host+':55555/'+key,status:200,mimeType:'font/woff2'}}});
  hit(customer);hit(customer);assert.equal(m.fonts(),1);
  hit(admin);assert.equal(m.fonts(),2);
  assert.deepEqual(m.issues(),[]);
});
test('A remote stylesheet or a policy error fails the browser check',()=>{
  const m=monitor(55555);
  m.accept({method:'Network.requestWillBeSent',params:{request:{url:'https://fonts.googleapis.com/css2',method:'GET'}}});
  m.accept({method:'Log.entryAdded',params:{entry:{source:'security',level:'error',text:'Blocked stylesheet'}}});
  assert.deepEqual(m.issues(),['external request','unexpected browser log']);
});
