import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {sanitizeMeterImage,verifyStoredMeterImage,MAX_METER_SIDE} from '../src/utils/chargingMeterImage.js';
const png=()=>sharp({create:{width:32,height:24,channels:3,background:'#123456'}}).png().toBuffer();
const rejects400=error=>error.status===400;
const rejects409=error=>error.status===409;
test('Sanitize PNG to versioned lossless evidence',async()=>{
  const result=await sanitizeMeterImage(await png());
  assert.equal(result.mime,'image/png');assert.equal(result.sanitizerVersion,1);
  const meta=await sharp(result.bytes).metadata();assert.equal(meta.width,32);assert.equal(meta.height,24);
  assert.equal((await verifyStoredMeterImage(result)).digest,result.digest);
});
test('Decode JPEG and strip EXIF metadata',async()=>{
  const input=await sharp(await png()).jpeg().withMetadata({orientation:6}).toBuffer();
  assert.ok((await sharp(input).metadata()).exif);
  const result=await sanitizeMeterImage(input);const meta=await sharp(result.bytes).metadata();
  assert.equal(meta.format,'png');assert.equal(meta.width,24);assert.equal(meta.height,32);assert.equal(meta.exif,undefined);assert.equal(meta.icc,undefined);
});
test('Reject fake and truncated images',async()=>{
  const input=await png();await assert.rejects(sanitizeMeterImage(input.subarray(0,20)),rejects400);
  await assert.rejects(sanitizeMeterImage(Buffer.from([255,216,255,0,0,0,0,0,0,0,255,217])),rejects400);
});
test('Reject PNG trailing bytes and animation marker',async()=>{
  const input=await png();await assert.rejects(sanitizeMeterImage(Buffer.concat([input,Buffer.from('extra')])),rejects400);
  const marker=Buffer.alloc(12);marker.write('acTL',4);
  await assert.rejects(sanitizeMeterImage(Buffer.concat([input.subarray(0,8),marker,input.subarray(8)])),rejects400);
});
test('Reject decoded pixel and side limit violations',async()=>{
  for(const [width,height] of [[2001,2000],[MAX_METER_SIDE+1,1]]){
    const input=await sharp({create:{width,height,channels:3,background:'#000000'}}).png().toBuffer();
    await assert.rejects(sanitizeMeterImage(input),rejects400);
  }
});
test('Reject missing sanitizer version, digest mismatch and wrong MIME',async()=>{
  const result=await sanitizeMeterImage(await png());
  for(const change of [{sanitizerVersion:undefined},{digest:'0'.repeat(64)},{mime:'image/jpeg'}]) await assert.rejects(verifyStoredMeterImage({...result,...change}),rejects409);
});
