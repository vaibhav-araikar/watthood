import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {startupPolicy} from '../src/config/stagingPolicy.js';

const host = 'stage.fixture.mongodb.net';
const uri = 'mongodb+srv://test:dummy%21@'+host+'/';
const web = 'https://app.example.test';
const admin = 'https://admin.example.test';
const base = Object.freeze({
  NODE_ENV:'production',WATTHOOD_ENV:'staging',PORT:'5000',
  MONGODB_DB_NAME:'watthood_staging',STAGING_MONGODB_HOST:host,MONGODB_URI:uri,
  CORS_ORIGINS:web+','+admin,ADMIN_ORIGIN:admin,JWT_ACCESS_SECRET:randomBytes(32).toString('hex'),
  OTP_HASH_SECRET:randomBytes(32).toString('hex')
});
const reject = patch => assert.throws(() => startupPolicy({...base,...patch}),/Invalid staging configuration/);
test('Accept a pinned target and return only an immutable non-secret summary',() => {
  const result = startupPolicy(base);
  assert.deepEqual(result,{mode:'staging',port:5000,dbName:'watthood_staging'});
  assert.ok(Object.isFrozen(result));
});
test('Accept the explicit staging URI path and restricted Atlas options',() => {
  const value = uri+'watthood_staging?retryWrites=true&w=majority&appName=Stage-1';
  assert.equal(startupPolicy({...base,MONGODB_URI:value}).mode,'staging');
});
test('Keep local development separate from staging',() => {
  assert.deepEqual(startupPolicy({NODE_ENV:'development',MONGODB_DB_NAME:'watthood_dev'}),{mode:'development'});
  reject({NODE_ENV:'development'});
  reject({NODE_ENV:'development',WATTHOOD_ENV:undefined});
  assert.throws(() => startupPolicy({NODE_ENV:'development',MONGODB_DB_NAME:'watthood_staging'}));
});
test('Deny missing or unsupported deployment modes',() => {
  for (const value of [undefined,'', 'production','Staging','preview']) reject({WATTHOOD_ENV:value});
  for (const value of [undefined,'', 'test','staging']) reject({NODE_ENV:value});
});
test('Reject implicit, development, test and commercial database names',() => {
  for (const value of [undefined,'','watthood_dev','watthood','watthood_prod','test','wh_test_deploy_01']) reject({MONGODB_DB_NAME:value});
});
test('Require a dedicated pinned SRV host and matching URI',() => {
  for (const value of [undefined,'','localhost',host+'.example.test','other.mongodb.net']) reject({STAGING_MONGODB_HOST:value});
  for (const value of [undefined,'',uri.replace('+srv',''),uri+'watthood_dev',uri+'admin',uri+'%61dmin',uri+'?tls=false',uri+'#x',
    uri.replace('test:dummy%21@',''),uri.replace(host,'127.0.0.1'),uri.replace(host,host+':27017'),uri.replace(host,host+'@other.mongodb.net')]) reject({MONGODB_URI:value});
});
test('Reject transport overrides, duplicate keys and malformed credentials',() => {
  for (const value of ['tlsInsecure=true','ssl=false','tlsAllowInvalidHostnames=true','directConnection=true',
    'authSource=admin','w=majority&w=majority','appName=demo%26tls=false','retryWrites=true&','tlsCAFile=x']) reject({MONGODB_URI:uri+'?'+value});
  for (const value of ['%FF','%00','bad%','raw/','bad?']) reject({MONGODB_URI:uri.replace('dummy%21',value)});
});
test('Require two distinct HTTPS origins and an exact admin match',() => {
  for (const value of [web,web+','+web,web+',*',web+', '+admin,web+','+admin+'/',web+','+admin+',https://another.example.test']) reject({CORS_ORIGINS:value});
  for (const value of ['http://app.example.test','https://localhost','https://127.0.0.1','https://staff@admin.example.test','https://a.test/path','https://a.test:8443','https://a.test?q']) reject({CORS_ORIGINS:value+','+admin});
  reject({ADMIN_ORIGIN:'https://other.example.test'});
});
test('Require an explicit canonical TCP port',() => {
  for (const value of [undefined,'0','-1','00080','65536','5000 ','3e3',5000]) reject({PORT:value});
  assert.equal(startupPolicy({...base,PORT:'65535'}).port,65535);
});
test('Require separate 32-byte secrets and reject simple placeholders',() => {
  for (const key of ['JWT_ACCESS_SECRET','OTP_HASH_SECRET']) {
    for (const value of [undefined,'','x'.repeat(64),'0'.repeat(64),'ab'.repeat(32)]) reject({[key]:value});
  }
  reject({OTP_HASH_SECRET:base.JWT_ACCESS_SECRET.toUpperCase()});
});
test('Reject inherited switches and any enabled delivery mode',() => {
  for (const name of ['ADMIN_AUTH_ENABLED','BOOKING_API_TEST_ENABLED','OTHER_TEST_ENABLED','OTP_DELIVERY_MODE','OTP_EMAIL_DELIVERY_MODE','PASSWORD_RESET_DELIVERY_MODE']) reject({[name]:'true'});
  assert.equal(startupPolicy({...base,ADMIN_AUTH_ENABLED:'false',OTP_DELIVERY_MODE:'disabled'}).mode,'staging');
});
test('Reject test credentials, mail credentials and synthetic account overrides',() => {
  for (const name of ['RESEND_API_KEY','GMAIL_USER','GMAIL_APP_PASSWORD','WATTHOOD_TEST_MONGO_URI','OTP_DEV_USER_ID','EMAIL_TEST_TO','CHARGING_AUTH_TEST_KEY','ADMIN_TOTP_ENCRYPTION_KEY']) reject({[name]:'configured'});
});
test('Do not include input values in validation errors',() => {
  const marker = 'redactThisValue';
  for (const name of ['JWT_ACCESS_SECRET','MONGODB_URI','ADMIN_ORIGIN','CORS_ORIGINS','PORT']) {
    assert.throws(() => startupPolicy({...base,[name]:marker}),err => !err.stack.includes(marker));
  }
});
