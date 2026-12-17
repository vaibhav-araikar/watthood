import sharp from 'sharp';
import {prepareEvidence} from './chargingMeterEvidence.js';
import {bookingError} from './bookingReservation.js';
export const METER_IMAGE_VERSION=1;
export const MAX_METER_PIXELS=4_000_000;
export const MAX_METER_SIDE=4096;
const options={limitInputPixels:MAX_METER_PIXELS,failOn:'warning',sequentialRead:true};
const invalid=()=>bookingError(400,'Invalid or unsupported meter image');
function inspectPng(bytes){
  let offset=8;
  while(offset+12<=bytes.length){
    const size=bytes.readUInt32BE(offset),end=offset+12+size;
    if(end>bytes.length) throw invalid();
    const name=bytes.toString('ascii',offset+4,offset+8);
    if(['acTL','fcTL','fdAT'].includes(name)) throw invalid();
    if(name==='IEND') {if(size!==0||end!==bytes.length) throw invalid(); return;}
    offset=end;
  }
  throw invalid();
}
async function checkedImage(bytes){
  const screened=prepareEvidence(bytes);
  if(screened.mime==='image/png') inspectPng(screened.bytes);
  const image=sharp(screened.bytes,options);
  const meta=await image.metadata();
  if(meta.format!==(screened.mime==='image/png'?'png':'jpeg')||!Number.isInteger(meta.width)||!Number.isInteger(meta.height)||meta.width<1||meta.height<1||meta.width>MAX_METER_SIDE||meta.height>MAX_METER_SIDE||meta.width*meta.height>MAX_METER_PIXELS||(meta.pages??1)!==1) throw invalid();
  return {image,screened};
}
// Lossless PNG output avoids resampling or lossy re-compression of meter digits.
// Sharp strips metadata by default; orientation is applied before encoding.
export async function sanitizeMeterImage(bytes){
  try {
    const {image}=await checkedImage(bytes);
    const output=await image.rotate().toColourspace('srgb').png().toBuffer();
    return {...prepareEvidence(output),sanitizerVersion:METER_IMAGE_VERSION};
  } catch {throw invalid();}
}
// Verify stored bytes without changing their digest. Legacy unprocessed bytes are not eligible.
export async function verifyStoredMeterImage(evidence){
  try {
    if(evidence?.sanitizerVersion!==METER_IMAGE_VERSION||evidence.mime!=='image/png') throw invalid();
    const {image,screened}=await checkedImage(evidence.bytes);
    if(screened.mime!==evidence.mime||screened.digest!==evidence.digest) throw invalid();
    await image.raw().toBuffer();
    return screened;
  } catch {throw bookingError(409,'Evidence integrity check failed');}
}
