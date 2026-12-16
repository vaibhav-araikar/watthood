// One bounded expiration pass at a time. Schedule the next pass only after completion.
export function startBookingScheduler({expire, intervalMs=30000, batchSize=50, logger=console, schedule=setTimeout, cancel=clearTimeout}={}) {
  if(typeof expire!=='function'||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>3600000||!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>100) throw new TypeError('Invalid booking scheduler configuration');
  let stopped=false, timer=null, active=null, cursor=null;
  function log(level,message){try{logger[level]?.(message);}catch{/* Logging must not interrupt maintenance. */}}
  function run(){
    if(stopped||active)return;
    active=Promise.resolve().then(()=>expire(batchSize,cursor)).then(result=>{
      if(result.expired>0)log('info',`Booking expiration: ${result.expired} expired`);
      if(result.failed>0)log('error',`Booking expiration: ${result.failed} failed; retry on subsequent sweep`);
      cursor=result.nextCursor??null;
    }).catch(()=>log('error','Booking expiration failed; retry scheduled')).finally(()=>{
      active=null;
      if(!stopped)timer=schedule(()=>{timer=null;run();},intervalMs);
    });
  }
  run();
  return {async stop(){stopped=true;if(timer!==null){cancel(timer);timer=null;}await active;}};
}
