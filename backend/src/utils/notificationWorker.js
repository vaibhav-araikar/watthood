// No overlapping passes, and shutdown waits for the current transaction batch.
export function startNotificationWorker({processBatch,intervalMs=30000,logger=console,schedule=setTimeout,cancel=clearTimeout}={}){
  if(typeof processBatch!=='function'||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>3600000)throw new TypeError('Invalid notification worker configuration');
  let stopped=false,timer=null,active=null;
  const log=(level,message)=>{try{logger[level]?.(message);}catch{}};
  function run(){
    if(stopped||active)return;
    active=Promise.resolve().then(()=>processBatch(50)).then(({processed,failed})=>{
      if(processed||failed)log('info',`Notification delivery: ${processed} processed, ${failed} failed`);
    }).catch(()=>log('error','Notification worker failed; retry scheduled')).finally(()=>{
      active=null;if(!stopped)timer=schedule(()=>{timer=null;run();},intervalMs);
    });
  }
  run();return {async stop(){stopped=true;if(timer!==null){cancel(timer);timer=null;}await active;}};
}
