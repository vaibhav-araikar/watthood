// Pure offline policy. All observations are synthetic. No network, notification or restart code.
export const route='/api/v1/health';
export const profiles=Object.freeze(['static','health-simulation']);
export const limits=Object.freeze({
  timeoutMs:4000,maxBytes:2048,maxAgeMs:90000,futureSkewMs:5000,
  cpuPct:85,memoryPct:85,diskPct:90,credits:10,certificateDays:14
});
const result=(reason,level='warning')=>Object.freeze({reason,level});
const natural=n=>Number.isSafeInteger(n) && n>=0;
const percent=n=>Number.isFinite(n) && n>=0 && n<=100;
const hostKeys=['cpuPct','memoryPct','diskPct'];
function requireMode(mode){
  if(!profiles.includes(mode))throw new Error('Invalid rehearsal profile');
}
function keys(object,list){
  return object && typeof object==='object' && !Array.isArray(object) &&
    Object.keys(object).length===list.length && list.every(k=>Object.hasOwn(object,k));
}

export function health(mode,sample,now){
  requireMode(mode);
  if(!sample)return result('missing');
  try {
    if(!natural(now) || sample.method!=='GET' || sample.path!==route)return result('wrong-probe','critical');
    if(sample.trustedTls!==true)return result('tls-unverified','critical');
    // A 502 alone cannot establish the absence of upstream requests.
    if(mode==='static' && sample.upstreamCalls!==0)return result('upstream-not-isolated','critical');
    if(mode==='health-simulation' && sample.upstreamCalls!==1)return result('upstream-count');
    if(!natural(sample.elapsedMs) || sample.elapsedMs>=limits.timeoutMs)return result('timeout');
    if(sample.redirect!==false || sample.setCookie!==false)return result('unexpected-header','critical');
    if(sample.cache!=='no-store' || typeof sample.mime!=='string' ||
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(sample.mime))return result('response-headers');
    const {status,raw}=sample;
    if(mode==='static' && status!==502)return result('unexpected-service','critical');
    if(typeof raw!=='string' || Buffer.byteLength(raw)>limits.maxBytes)return result('response-size');
    const body=JSON.parse(raw);
    // The fixture proxy serializes compact JSON. Require that representation to reject duplicate fields.
    if(JSON.stringify(body)!==raw)return result('response-shape');
    if(status===502){
      if(!keys(body,['success','message']) || body.success!==false ||
         body.message!=='Health unavailable')return result('response-shape');
      return mode==='static'?result('expected-offline','ok'):result('upstream-unavailable');
    }
    if(![200,503].includes(status))return result('http-error');
    const up=status===200;
    if(!keys(body,['success','message','database','timestamp']) ||
      body.success!==up || body.database!==(up?'connected':'disconnected') ||
      body.message!==(up?'WattHood backend is running':'Database is unavailable'))return result('response-shape');
    const t=Date.parse(body.timestamp);
    if(!natural(t) || new Date(t).toISOString()!==body.timestamp ||
      now-t>limits.maxAgeMs || t-now>limits.futureSkewMs)return result('invalid-time');
    return up?result('connected','ok'):result('database-unavailable');
  }catch{return result('response-shape');}
}

export function resources(sample){
  if(!sample)return result('missing');
  if(sample.instanceOk===false)return result('instance-status','critical');
  if(Number.isFinite(sample.certificateDays) && sample.certificateDays<=0)return result('certificate-expired','critical');
  if(sample.instanceOk!==true || !hostKeys.every(k=>percent(sample[k])) ||
    !Number.isFinite(sample.credits) || sample.credits<0 ||
    !Number.isFinite(sample.certificateDays))return result('incomplete-metrics');
  if(sample.certificateDays<=limits.certificateDays)return result('renew-certificate');
  if(sample.diskPct>=limits.diskPct)return result('disk-pressure');
  if(sample.memoryPct>=limits.memoryPct)return result('memory-pressure');
  if(sample.cpuPct>=limits.cpuPct)return result('cpu-pressure');
  if(sample.credits<=limits.credits)return result('low-credits');
  return result('within-example-limits','ok');
}

// One state per observer. Every scheduled tick is explicit, including a missing sample.
// Missing ticks break streaks. The caller must record null for a known failed observation.
export function monitor(mode){
  requireMode(mode);
  const streams=new Map();
  return function observe(channel,at,sample){
    if(!['customer','admin','host'].includes(channel) || !natural(at))throw new Error('Invalid observation');
    const step=channel==='host'?300000:60000;
    const old=streams.get(channel);
    if(old && at-old.at<step)throw new Error('Duplicate or early observation');
    const state=old??{open:false,bad:0,good:0};
    if(old && at-old.at!==step){state.good=0;state.bad=0;}
    const verdict=channel==='host'?resources(sample):health(mode,sample,at);
    const good=verdict.level==='ok';
    state.good=good?Math.min(2,state.good+1):0;
    state.bad=good?0:Math.min(2,state.bad+1);
    let transition='none';
    if(!state.open && (verdict.level==='critical' || state.bad===2)){
      transition='open';
      state.open=true;
    }else if(state.open && state.good===2){
      transition='clear';
      state.open=false;
    }
    state.at=at;
    streams.set(channel,state);
    return Object.freeze({channel,...verdict,transition,open:state.open});
  };
}
