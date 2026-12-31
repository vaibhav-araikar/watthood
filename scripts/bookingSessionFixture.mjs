// Single synthetic reservation for the disposable browser fixture and Node tests.
// All clock advances and participant switches are lab-only. No production imports.
export function bookingSessionFixture(request) {
  const bookingId='b'.repeat(24), sessionId='c'.repeat(24);
  const token='abcd0123'.repeat(8);
  const requireValue = ok => { if(!ok)throw Object.assign(Error('Sample state changed'),{response:{status:409}}); };
  const iso=n=>new Date(n).toISOString();
  const start=Date.parse(request.startsAt), end=Date.parse(request.endsAt);
  requireValue(end-start===3600000 && request.reviewed.pricePerKWhPaise===850 &&
    request.reviewed.powerKW===7.4 && request.connector==='type2');
  const row={id:bookingId,chargerId:request.chargerId,connector:request.connector,
    startsAt:request.startsAt,endsAt:request.endsAt,revision:0,status:'requested',
    responseDeadline:iso(Math.min(Date.now()+900000,start-1000)),currency:'INR',
    pricePerKWhPaise:850,powerKW:7.4};
  let admitted=false, session=null, auth=null, proof=null, initial=null, final=null, sequence=0;
  const total=()=>({energyConsumedWh:final-initial,electricityCostPaise:Math.round((final-initial)*850/1000)});
  function booking(role,op,args){
    requireValue(['driver','host'].includes(role));
    if(op==='history'){
      requireValue(args.as===role);
      return {bookings:args.status && args.status!==row.status ? []:[{...row}],nextCursor:null};
    }
    if(op==='bookingDetails' && role==='driver' && args===bookingId)return {...row};
    if(op==='location' && role==='driver' && args===bookingId && row.status==='confirmed' &&
      (admitted || (Date.now()>=start-86400000 && Date.now()<end)))return {
        address:{addressLine1:'Demo gate',city:'Mumbai',state:'Maharashtra',postalCode:'400001',country:'India'},
        location:{type:'Point',coordinates:[72.88,19.01]}};
    requireValue(!admitted && args?.id===bookingId && args.revision===row.revision);
    const action = role==='host' && op==='hostAction' ? args.action : role==='driver' && op==='cancel' ? 'cancel' : '';
    requireValue((row.status==='requested' && ['accept','reject','cancel'].includes(action)) ||
      (row.status==='confirmed' && action==='cancel'));
    row.status={accept:'confirmed',reject:'rejected',cancel:'cancelled'}[action];
    return {id:bookingId,status:row.status,revision:++row.revision};
  }
  function actions(role){
    if(!admitted || ['cancelled','rejected','completed'].includes(row.status))return [];
    const host=role==='host';
    if(!session)return host?[]:['check_in'];
    if(proof)return host?[]:['verify_'+proof.kind];
    switch(session.status){
      case 'checked_in':return host?[]:['issue_authorization'];
      case 'awaiting_authorization':
        if(auth.state==='active' && Date.now()>=auth.expiresAt)return host?[]:['issue_authorization'];
        return host?[auth.state==='consumed'?'submit_initial':'verify_authorization']:[];
      case 'ready_to_start':return host?['start']:[];
      case 'in_progress':return ['progress','stop'];
      case 'awaiting_final_verification':return final!==null?['complete']:host?['submit_final']:[];
      default:return [];
    }
  }
  function recovery(role){
    const stopped=!!session?.endedAt;
    return {role,booking:{id:bookingId,revision:row.revision,status:row.status,startsAt:row.startsAt,endsAt:row.endsAt},
      session:session?{...session}:null,actions:actions(role),
      pendingReading:proof?{id:proof.id,kind:proof.kind,readingWh:proof.readingWh}:null,
      authorization:auth && session.status==='awaiting_authorization'?{...auth}:null,
      meter:stopped?{initialWh:initial,latestWh:initial,finalWh:final}:null};
  }
  async function charging(role,op,args){
    requireValue(['driver','host'].includes(role));
    const can=name=>actions(role).includes(name);
    const move=status=>{session.status=status;return {id:sessionId,status,revision:++session.revision};};
    if(op==='recovery'){requireValue(args===bookingId);return recovery(role);}
    if(op==='checkIn'){
      requireValue(can('check_in') && args.bookingId===bookingId && args.revision===row.revision);
      session={id:sessionId,bookingId,revision:0,status:'checked_in',powerKW:7.4,pricePerKWhPaise:850};
      return {id:sessionId,status:session.status,revision:0};
    }
    requireValue(session && args.sessionId===sessionId && args.revision===session.revision);
    if(op==='issue' && can('issue_authorization')){
      auth={state:'active',expiresAt:Date.now()+300000};
      return {...move('awaiting_authorization'),token,expiresAt:auth.expiresAt};
    }
    if(op==='verifyAuthorization' && can('verify_authorization')){
      requireValue(args.token===token);auth.state='consumed';
      return {authorized:true,revision:session.revision};
    }
    if(op==='submitReading' && can('submit_'+args.kind)){
      requireValue(args.file?.type==='image/png' && args.file.size>0 && args.file.size<=2097152 &&
        args.readingWh===(args.kind==='initial'?1450200:1456450));
      const bytes=await args.file.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      requireValue(can('submit_'+args.kind) && args.revision===session.revision);
      proof={id:(++sequence).toString(16).padStart(24,'0'),kind:args.kind,readingWh:args.readingWh,digest,blob:args.file};
      if(args.kind==='final')session.revision++;
      return {readingId:proof.id,digest,revision:session.revision};
    }
    if((op==='evidence'||op==='verify') && can('verify_'+args.kind)){
      requireValue(proof.id===args.readingId);
      const {digest,readingWh,blob}=proof;
      if(op==='evidence')return {digest,readingWh,blob};
      requireValue(args.digest===digest && typeof args.accepted==='boolean');
      if(args.accepted && args.kind==='initial'){initial=readingWh;move('ready_to_start');}
      if(args.kind==='final'){session.revision++;if(args.accepted)final=readingWh;}
      proof=null;return {readingId:args.readingId,verified:args.accepted,revision:session.revision};
    }
    if(op==='start' && can('start')){
      session.startedAt=iso(start);row.status='in_progress';row.revision++;return move('in_progress');
    }
    if(op==='progress' && can('progress'))return {...session,initialReadingWh:initial,latestReadingWh:initial,
      durationSeconds:60,energyWh:0,electricityCostPaise:0};
    if(op==='stop' && can('stop')){
      session.endedAt=iso(end);return move('awaiting_final_verification');
    }
    if(op==='complete' && can('complete')){
      row.status='completed';row.revision++;Object.assign(session,total());
      return {...move('completed'),...total()};
    }
    requireValue(false);
  }
  return {booking,charging,arrive(){requireValue(row.status==='confirmed');admitted=true;}};
}

export async function samplePhoto(kind){
  const el=document.createElement('canvas');
  el.width=520;el.height=172;
  const c=el.getContext('2d');
  c.fillStyle='#10291d';c.fillRect(0,0,520,172);c.fillStyle='#80f9ac';
  c.font='bold 20px sans-serif';c.fillText('SAMPLE EV METER',25,45);
  c.fillStyle='#ffffff';c.font='bold 52px monospace';
  c.fillText((kind==='initial'?'1450.200':'1456.450')+' kWh',25,121);
  return new Promise(resolve=>el.toBlob(resolve,'image/png'));
}
