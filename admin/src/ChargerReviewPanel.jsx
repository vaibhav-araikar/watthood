import React,{useEffect,useRef,useState} from 'react';
import {ShieldCheck,MapPin,Image,RefreshCw} from 'lucide-react';
import './charger-review.css';
const labels={location:'Independent installation location matches saved coordinates',equipment:'Equipment and connector condition independently checked',metering:'Metering suitability and accuracy independently checked',electricalSafety:'Qualified electrical safety documentation checked',propertyAuthorization:'Property permission and authorization independently checked',safeAccess:'Safe vehicle access independently checked'};
const label=value=>String(value??'—').replaceAll('_',' ');
const base=id=>'/api/v1/admin/operations/chargers/'+encodeURIComponent(id)+'/review';
async function request(path,token,options={}) {
  const response=await fetch(path,{...options,credentials:'omit',cache:'no-store',headers:{Authorization:`Bearer ${token}`,...options.headers}});
  if(!response.ok){const body=await response.json().catch(()=>null);throw Object.assign(new Error(body?.message||'Review request failed'),{status:response.status});}
  return response;
}
function EvidencePhoto({id,revision,type,token,onUnauthorized,onViewed}) {
  const [url,setUrl]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef(null),objectUrl=useRef(null);
  useEffect(()=>()=>{active.current?.abort();if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);},[]);
  async function view(){
    if(active.current)return;
    const controller=new AbortController();active.current=controller;setBusy(true);setError('');
    try{
      const response=await request(base(id)+'/evidence/'+encodeURIComponent(type),token,{headers:{'X-Charger-Updated-At':revision},signal:controller.signal});
      const blob=await response.blob();
      if(controller.signal.aborted)return;
      if(blob.type!=='image/webp'||blob.size<1||blob.size>750*1024)throw new Error('Unexpected evidence response');
      const next=URL.createObjectURL(blob);objectUrl.current=next;setUrl(next);
    }catch(e){if(!controller.signal.aborted){if(e.status===401)onUnauthorized();else setError(e.message);}}
    finally{active.current=null;if(!controller.signal.aborted)setBusy(false);}
  }
  return <div className="review-photo"><strong>{label(type)}</strong>{url?<img src={url} alt={label(type)+' private evidence'} onLoad={()=>onViewed(type)} onError={()=>setError('Unable to decode evidence image')}/>:<button type="button" className="ops-button" disabled={busy} onClick={view}><Image size={16}/>{busy?'Loading…':'View private evidence'}</button>}{error&&<p className="error" role="alert">{error}</p>}</div>;
}
export default function ChargerReviewPanel({row,session,onUnauthorized,onChanged}) {
  if(!session.admin.permissions.includes('chargers:review'))return null;
  return <Review key={row._id} id={row._id} session={session} onUnauthorized={onUnauthorized} onChanged={onChanged}/>;
}
function Review({id,session,onUnauthorized,onChanged}) {
  const [data,setData]=useState(null),[reload,setReload]=useState(0),[error,setError]=useState(''),[reason,setReason]=useState(''),[action,setAction]=useState(''),[method,setMethod]=useState(''),[reference,setReference]=useState(''),[checks,setChecks]=useState({}),[viewed,setViewed]=useState([]),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false);
  const running=useRef(false),mutation=useRef(null);
  useEffect(()=>()=>mutation.current?.abort(),[]);
  useEffect(()=>{
    const controller=new AbortController();setData(null);setError('');setAction('');setReason('');setMethod('');setReference('');setChecks({});setViewed([]);setConfirmed(false);
    request(base(id),session.token,{signal:controller.signal}).then(r=>r.json()).then(body=>{if(!controller.signal.aborted)setData(body.data);}).catch(e=>{if(!controller.signal.aborted){if(e.status===401)onUnauthorized();else setError(e.message);}});
    return()=>controller.abort();
  },[id,session.token,reload,onUnauthorized]);
  async function submit(event){
    event.preventDefault();if(running.current||!canSubmit)return;
    const controller=new AbortController();mutation.current=controller;running.current=true;setBusy(true);setError('');
    try{
      const body={action,reason:reason.trim(),expectedUpdatedAt:data.charger.updatedAt,...(action==='approve'?{verification:{method,reference:reference.trim(),checks}}:{})};
      await request(base(id),session.token,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
      if(!controller.signal.aborted)onChanged(action==='approve'?'Charger approved. Availability remains offline.':action==='reject'?'Charger rejected. Review notes are visible to the host.':action==='suspend'?'Charger suspended and taken offline.':action==='reopen'?'Charger reopened as draft. Fresh review is required.':'Charger returned to draft for corrections.');
    }catch(e){if(!controller.signal.aborted){if(e.status===401)onUnauthorized();else setError(e.message);}}
    finally{running.current=false;mutation.current=null;if(!controller.signal.aborted)setBusy(false);}
  }
  const c=data?.charger;
  const allViewed=data?.evidence?.every(item=>item.uploaded&&viewed.includes(item.type));
  const approvalReady=Boolean(data?.readiness?.ready&&data?.ownerEligible&&allViewed&&Object.keys(labels).every(key=>checks[key]===true)&&method&&reference.trim().length>=10);
  const actions=c?.status==='approved'&&['offline','available','maintenance'].includes(c.availabilityStatus)?['suspend']:c?.availabilityStatus!=='offline'?[]:c?.status==='pending_review'?['approve','reject']:c?.status==='rejected'?['return_to_draft']:c?.status==='suspended'&&data.ownerEligible?['reopen']:[];
  const canSubmit=actions.includes(action)&&confirmed&&reason.trim().length>=10&&reason.trim().length<=300&&(action!=='approve'||approvalReady);
  return <section className="charger-review"><div className="ops-heading"><h3><ShieldCheck size={20}/> Independent charger review</h3><button type="button" className="ops-button" disabled={busy} onClick={()=>setReload(x=>x+1)}><RefreshCw size={16}/> Reload review</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!c?!error&&<p role="status">Loading private review…</p>:<>
      <p className="ops-note">Restricted evidence. Do not copy or share private location or photos. A host pin or photograph alone is not independent verification.</p>
      <dl className="ops-details"><div><dt>Review status</dt><dd>{label(c.status)}</dd></div><div><dt>Host</dt><dd>{data.host?.displayName??'Unavailable'}</dd></div><div><dt>Owner eligible</dt><dd>{data.ownerEligible?'Yes':'No'}</dd></div><div><dt>Property authorization (declared)</dt><dd>{label(data.host?.propertyAuthorization)}</dd></div><div><dt>Equipment</dt><dd>{[c.configuration?.equipment?.manufacturer,c.configuration?.equipment?.model].filter(Boolean).join(' ')||'Not configured'}</dd></div><div><dt>Connectors</dt><dd>{c.connectorTypes?.join(', ')}</dd></div><div><dt>Meter</dt><dd>{label(c.configuration?.metering?.type)}</dd></div><div><dt>Weekly operating slots</dt><dd>{c.configuration?.operatingHours?.length??0}</dd></div><div><dt>Safe access declaration</dt><dd>{c.confirmsSafeAccess?'Yes':'No'}</dd></div><div><dt>Previous review notes</dt><dd>{c.reviewNotes||'None'}</dd></div></dl>
      <div className="review-location"><h4><MapPin size={18}/> Registered installation location</h4><p>{[c.address?.addressLine1,c.address?.addressLine2,c.address?.city,c.address?.state,c.address?.postalCode,c.address?.country].filter(Boolean).join(', ')}</p><p>{c.location?.coordinates?.length===2?`Latitude ${c.location.coordinates[1]}, longitude ${c.location.coordinates[0]}`:'Location not confirmed'}</p><p>Source: {label(c.locationSource)} · {c.locationVerified?'Verified':'Not verified'}</p><p>{c.accessInstructions||''}</p></div>
      <h4>Readiness checks</h4>{data.readiness.ready?<p className="review-ok">Required data and evidence present. Independent review still required.</p>:<ul>{data.readiness.missing.map(item=><li key={item}>{item}</li>)}</ul>}
      <h4>Private evidence</h4><div className="review-evidence-grid">{data.evidence.map(item=>item.uploaded?<EvidencePhoto key={c.updatedAt+item.type} id={id} revision={c.updatedAt} type={item.type} token={session.token} onUnauthorized={onUnauthorized} onViewed={type=>setViewed(old=>old.includes(type)?old:[...old,type])}/>:<div className="review-photo" key={item.type}>{label(item.type)}: not uploaded</div>)}</div>
      {actions.length>0?<form className="review-form" onSubmit={submit}><h4>Review decision</h4><fieldset disabled={busy}><label>Action<select required value={action} onChange={e=>{setAction(e.target.value);setConfirmed(false);}}><option value="">Select action</option>{actions.map(a=><option key={a} value={a}>{label(a)}</option>)}</select></label>
        {action==='approve'&&<><p>Approval requires viewing all five photographs and completing independent checks. Only attest to checks that were actually completed.</p><label>Verification method<select required value={method} onChange={e=>setMethod(e.target.value)}><option value="">Select method</option><option value="site_inspection">Site inspection</option><option value="independent_survey">Independent survey</option></select></label><label>Internal inspection / survey reference<input value={reference} onChange={e=>setReference(e.target.value)} minLength={10} maxLength={300} required placeholder="Reference to actual inspection record"/></label>{Object.entries(labels).map(([key,text])=><label className="review-check" key={key}><input type="checkbox" checked={checks[key]===true} onChange={e=>setChecks(old=>({...old,[key]:e.target.checked}))}/>{text}</label>)}<p>{viewed.length}/5 evidence images viewed.</p></>}
        {action==='suspend'&&<p>Suspension disables availability and location verification. Occupied chargers cannot be suspended here.</p>}{action==='reopen'&&<p>Reopening returns the charger to draft. The host must resubmit for independent review.</p>}
        <label>Review notes (visible to host)<textarea required minLength={10} maxLength={300} rows={3} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Document the decision without sensitive internal information"/></label><label className="review-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirm decision for this charger revision</label><button className="primary" disabled={!canSubmit||busy}>{busy?'Saving…':action?label(action):'Save decision'}</button></fieldset></form>:<p className="ops-note">No review action available for this charger state. Drafts must be submitted by the host.</p>}
    </>}
  </section>;
}
