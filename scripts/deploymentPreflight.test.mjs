import test from 'node:test';
import assert from 'node:assert/strict';
import {checkBundle, checkClosed, checkHealth, checkOrigin} from './deploymentPreflight.mjs';

const entry = 'assets/index-test.js';
const userCode = 'const api = {baseURL:"/api/v1"}, routes = ["/login","/discover"]';
function assets(code = userCode) {
  return new Map([
    ['index.html','<meta name="robots" content="noindex,nofollow"><div id="root"></div><script type="module" src="/'+entry+'"></script>'],
    [entry,Buffer.from(code)]
  ]);
}
test('Separate client and admin builds require their expected API base',() => {
  assert.equal(checkBundle('frontend',assets()),userCode.length);
  assert.ok(checkBundle('admin',assets('fetch("/api/v1/admin/auth/login")')));
  assert.throws(() => checkBundle('admin',assets()));
  assert.throws(() => checkBundle('frontend',assets(userCode.replace('/api/v1','/api/v2'))));
});
test('Reject missing assets, invalid entry points and external references',() => {
  const files = assets();
  files.delete(entry);
  assert.throws(() => checkBundle('frontend',files));
  for (const url of ['//site.example/app.js','/../app.js','https://site.example/app.js']) {
    const data = assets();
    data.set('index.html',data.get('index.html').replace('/'+entry,url));
    assert.throws(() => checkBundle('frontend',data));
  }
});
test('Enforce the decimal 500 kB entry limit',() => {
  assert.equal(checkBundle('frontend',assets(userCode.padEnd(500000))),500000);
  assert.throws(() => checkBundle('frontend',assets(userCode.padEnd(500001))));
});
test('Reject source maps, credential files and dotfiles',() => {
  for (const name of ['.env','assets/.env.local','assets/main.js.map','site.key','.git/config']) {
    assert.throws(() => checkBundle('frontend',assets().set(name,'example')));
  }
});
test('Check lazy chunks for private configuration and development endpoints',() => {
  for (const value of ['JWT_ACCESS_SECRET','mongodb+srv://example.test','/auth-test',
    'http://127.0.0.1:5000/api/v1','X-WattHood-Audit','BOOKING_API_TEST_ENABLED']) {
    assert.throws(() => checkBundle('frontend',assets().set('assets/lazy.js',value)));
  }
});
test('Admin indexing restrictions are required',() => {
  const data = assets('"/api/v1/admin/auth"');
  data.set('index.html',data.get('index.html').replace('noindex','index'));
  assert.throws(() => checkBundle('admin',data));
});
test('Health status and response must agree without extra fields',() => {
  const data = {success:true,database:'connected',message:'online',timestamp:new Date().toISOString()};
  checkHealth({status:200,data},true,() => true);
  assert.throws(() => checkHealth({status:503,data},true,() => true));
  assert.throws(() => checkHealth({status:200,data},true,() => false));
  assert.throws(() => checkHealth({status:200,data:{...data,internal:1}},true,() => true));
});
test('Require exact allowed origins and omit grants for untrusted origins',() => {
  const origin = 'https://web.example.test';
  const headers = new Headers({'vary':'Origin','access-control-allow-origin':origin,'access-control-allow-credentials':'true'});
  checkOrigin(headers,origin);
  assert.throws(() => checkOrigin(headers,null));
  headers.set('access-control-allow-origin','*');
  assert.throws(() => checkOrigin(headers,origin));
  headers.delete('access-control-allow-origin');
  checkOrigin(headers,null);
});
test('Unexpected access, redirects, errors and private response fields fail the baseline',() => {
  const data = {success:false,message:'Not found'};
  checkClosed({status:404,data});
  for (const status of [200,302,401,500]) assert.throws(() => checkClosed({status,data}));
  assert.throws(() => checkClosed({status:404,data:{...data,details:1}}));
});
