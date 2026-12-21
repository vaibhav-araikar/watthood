import {test} from 'node:test';
import assert from 'node:assert/strict';
import {admin,customer,route,validHealth,openRouting} from './stagingRouting.mjs';

const id='0123456789abcdef01234567';
test('Customer pages recover on navigation with the query intact',() => {
  for (const path of ['/','/discover?lat=1&x=2','/account/preferences','/verify?next=%2Faccount',
    '/reset-password?token=test','/book/'+id,'/bookings/'+id,'/host/bookings/'+id+'/charging']) {
    assert.equal(route(customer,'GET',path),'index.html');
  }
});
test('Keep the admin root separate from driver, host and development pages',() => {
  assert.equal(route(admin,'HEAD','/'),'index.html');
  for (const path of ['/login','/discover','/host/bookings','/account','/favicon.svg','/auth-test']) {
    assert.equal(route(admin,'GET',path),null);
  }
  assert.equal(route('unknown.test','GET','/'),null);
});
test('A direct health GET is the only upstream route',() => {
  for (const host of [admin,customer]) {
    assert.equal(route(host,'GET','/api/v1/health'),'health');
    for (const path of ['/api','/api/v1/health?debug=1','/api/v1/health/','/api/v1/admin/auth/login',
      '/api/v1/auth/login','/api/v1/notifications','/api/v1/bookings']) {
      for (const method of ['GET','POST','HEAD']) assert.equal(route(host,method,path),null);
    }
    assert.equal(route(host,'HEAD','/api/v1/health'),null);
    assert.equal(route(host,'POST','/api/v1/health'),null);
  }
});
test('Reject unsupported methods, malformed IDs and ambiguous paths before lookup',() => {
  for (const path of ['/auth-test','/bookings/bad','/bookings/'+id+'x','/host/bookings/'+id,
    '//discover','/account/../login','/account%2fprofile','/account\\profile','/login?'+'x'.repeat(4096),
    'https://app.example.test/login','/assets/../index.html','/.env','/src/main.jsx','/index.html']) {
    assert.equal(route(customer,'GET',path),null);
  }
  for (const method of ['POST','DELETE','OPTIONS','PATCH']) assert.equal(route(customer,method,'/'),null);
});
test('Only generated script and stylesheet paths reach the asset map',() => {
  assert.equal(route(admin,'GET','/assets/index-Abcd_12-.js'),'assets/index-Abcd_12-.js');
  assert.equal(route(customer,'HEAD','/assets/host-XyZ98765.css?v=1'),'assets/host-XyZ98765.css');
  for (const path of ['/assets/a.js','/assets/a-abcdefgh.js.map','/assets/a-abcdefgh.html','/assets/.key']) {
    assert.equal(route(admin,'GET',path),null);
  }
});
const ok = {success:true,database:'connected',message:'WattHood backend is running',timestamp:new Date().toISOString()};
test('Preserve the status and exact public fields for both health states',() => {
  assert.ok(validHealth(200,ok));
  const down={...ok,database:'disconnected',success:false,message:'Database is unavailable'};
  assert.ok(validHealth(503,down));
  assert.equal(validHealth(503,ok),false);
  assert.equal(validHealth(200,down),false);
});
test('Keep private upstream fields, arbitrary messages and redirects out of health',() => {
  for (const body of [null,[],{...ok,uri:'example'},{...ok,message:'private'},{...ok,timestamp:'yesterday'}]) {
    assert.equal(validHealth(200,body),false);
  }
  assert.equal(validHealth(302,ok),false);
});
test('Do not open a listener with an invalid backend port',async () => {
  for (const port of [0,65536,'8080',undefined]) await assert.rejects(openRouting({port}),/port/);
});
