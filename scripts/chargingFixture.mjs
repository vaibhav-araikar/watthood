// Only imported by the isolated UI lab. Simulates two views of one booking.
export function chargingFixture(stage = 'ready') {
  const bookingId='b'.repeat(24), id='c'.repeat(24), readingId='d'.repeat(24);
  const token='e'.repeat(64);
  let revision=4, verified=false, latest=1452300, base=1450200, value=1456450;
  let state=stage;
  const expiresAt=Date.now()+300000;
  const statuses={ check:null, checked:'checked_in', token:'awaiting_authorization',
    initial:'awaiting_authorization', verifyInitial:'awaiting_authorization', ready:'ready_to_start',
    running:'in_progress', intermediate:'in_progress', stopped:'awaiting_final_verification',
    review:'awaiting_final_verification', final:'awaiting_final_verification', done:'completed' };
  const pending={verifyInitial:'initial',intermediate:'intermediate',review:'final'};
  const byHost={token:['verify_authorization'],initial:['submit_initial'],ready:['start'],
    running:['progress','stop','submit_intermediate'],intermediate:['progress','stop'],stopped:['submit_final'],final:['complete']};
  const byDriver={check:['check_in'],checked:['issue_authorization'],verifyInitial:['verify_initial'],
    running:['stop','progress'],intermediate:['stop','progress','verify_intermediate'],review:['verify_final'],final:['complete']};
  const sample = {id,pricePerKWhPaise:850,powerKW:7.4};
  function total(wh) { return Math.round(wh*850/1000); }
  function amount(){
    return {energyConsumedWh:value-base,electricityCostPaise:total(value-base)};
  }
  function get(role) {
    const status=statuses[state], active=status==='in_progress', done=state==='done';
    const stopped=done||status==='awaiting_final_verification', final=state==='final'||done;
    const extra=done?amount():{};
    return {
      booking:{id:bookingId,revision:2,status:done?'completed':active||stopped?'in_progress':'confirmed'},
      role,session:status?{...sample,bookingId,revision,status,...extra,
        startedAt:active||stopped?'2026-12-31T08:00:00.000Z':null,endedAt:stopped?'2026-12-31T09:00:00.000Z':null}:null,
      actions:(role==='host'?byHost:byDriver)[state]||[],
      meter:stopped?{initialWh:base,latestWh:latest,finalWh:final?value:null}:null,
      pendingReading:pending[state]?{id:readingId,kind:pending[state],readingWh:value}:null,
      authorization:status==='awaiting_authorization'?{state:state==='token'?'active':'consumed',expiresAt}:null,
    };
  }
  async function picture() {
    const el=document.createElement('canvas');
    el.width=560;el.height=200;
    const c=el.getContext('2d');
    c.fillStyle='#081e17';c.fillRect(0,0,560,200);
    c.fillStyle='#adf7d0';c.font='bold 20px sans-serif';c.fillText('SAMPLE EV METER',28,52);
    c.fillStyle='#ffffff';c.font='bold 54px monospace';c.fillText((value/1000).toFixed(3)+' kWh',28,135);
    const blob=await new Promise(resolve=>el.toBlob(resolve,'image/png'));
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
    return {blob,readingWh:value,digest:Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')};
  }
  function api(role,op,args) {
    if(op==='recovery' && args===bookingId)return get(role);
    if(op==='checkIn' && state==='check' && role==='driver'){
      state='checked';return {id,revision,status:statuses[state]};
    }
    const authorized=get(role).actions;
    if(args.sessionId!==id || args.revision!==revision)throw Error('Sample revision');
    if(op==='progress' && authorized.includes('progress'))return {...sample,revision,status:'in_progress',
      initialReadingWh:base,latestReadingWh:latest,energyWh:latest-base,electricityCostPaise:total(latest-base),durationSeconds:1800};
    if(op==='issue' && authorized.includes('issue_authorization')){
      state='token';return {token,revision:++revision,expiresAt};
    }
    if(op==='verifyAuthorization' && authorized.includes('verify_authorization') && args.token===token){
      state='initial';return {authorized:true,revision};
    }
    if(['start','stop','complete'].includes(op) && authorized.includes(op)){
      state={start:'running',stop:'stopped',complete:'done'}[op];
      return {id,status:statuses[state],revision:++revision,...(state==='done'?amount():{})};
    }
    if(op==='submitReading' && authorized.includes('submit_'+args.kind)){
      value=args.readingWh;
      state={initial:'verifyInitial',intermediate:'intermediate',final:'review'}[args.kind];
      if(args.kind!=='initial')revision++;
      return {readingId,revision,digest:'f'.repeat(64)};
    }
    if(authorized.includes('verify_'+args.kind) && args.readingId===readingId){
      if(op==='evidence')return picture();
      if(op==='verify'){
        verified=args.accepted;
        if(args.kind==='initial'){
          if(verified)base=latest=value;
          state=verified?'ready':'initial';
        } else if(args.kind==='intermediate'){
          if(verified)latest=value;
          state='running';
        } else state=verified?'final':'stopped';
        if(args.kind!=='initial'||verified)revision++;
        return {readingId,revision,verified};
      }
    }
    throw Object.assign(Error('Sample action'),{response:{status:409}});
  }
  return {api,get};
}
