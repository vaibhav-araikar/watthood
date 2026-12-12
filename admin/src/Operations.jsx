import React, {useEffect, useState} from 'react';
import {RefreshCw, Search, ChevronLeft, ChevronRight, Users, House, BatteryCharging, ShieldCheck} from 'lucide-react';
import './operations.css';
import UserStatusPanel from './UserStatusPanel.jsx';
import ChargerReviewPanel from './ChargerReviewPanel.jsx';

const label = value => value == null ? '—' : String(value).replaceAll('_',' ');
const date = value => value ? new Date(value).toLocaleString('en-IN') : '—';
const place = row => [row.address?.city,row.address?.state].filter(Boolean).join(', ') || '—';
const status = value => <span className={'ops-tag '+(['active','approved'].includes(value)?'good':['suspended','rejected'].includes(value)?'bad':'')}>{label(value)}</span>;
const formats = {
  Users: {endpoint:'users', permission:'users:read', search:'Search name, email or phone', statuses:['active','suspended','deletion_pending'], columns:[['Name',r=>r.name],['Email',r=>r.email],['Phone',r=>r.phone],['Role',r=>label(r.role)],['Status',r=>status(r.accountStatus)],['Email verified',r=>r.emailVerifiedAt?'Yes':'No'],['Joined',r=>date(r.createdAt)],['Last login',r=>date(r.lastLoginAt)]]},
  Hosts: {endpoint:'hosts',permission:'hosts:read',search:'Search host name, city or state',statuses:['draft','pending_review','approved','rejected'], columns:[['Host',r=>r.displayName],['City / state',place],['Property',r=>label(r.propertyType)],['Authorization',r=>label(r.propertyAuthorization)],['Activation status',r=>status(r.status)],['Submitted',r=>date(r.submittedAt)],['Activated / reviewed',r=>date(r.reviewedAt)]]},
  Chargers: {endpoint:'chargers',permission:'chargers:read',search:'Search charger name, city or state',statuses:['draft','pending_review','approved','rejected','suspended'], columns:[['Charger',r=>r.name],['City / state',place],['Type',r=>r.chargingType?.toUpperCase()],['Power',r=>r.powerKW==null?'—':`${r.powerKW} kW`],['Rate',r=>r.pricePerKWhPaise==null?'—':`₹${(r.pricePerKWhPaise/100).toFixed(2)}/kWh`],['Review status',r=>status(r.status)],['Availability',r=>label(r.availabilityStatus)],['Location verified',r=>r.locationVerified?'Yes':'No']]},
  'Audit logs': {endpoint:'audit',permission:'audit:read',statuses:['admin.login','admin.logout','user.suspend','user.reactivate','charger.approve','charger.reject','charger.return_to_draft','charger.evidence_view','host.suspend','host.reactivate','charger.suspend','charger.reopen'],columns:[['Event',r=>r.action],['Administrator ID',r=>String(r.adminId)],['Session ID',r=>String(r.sessionId)],['Time',r=>date(r.createdAt)],['Target record',r=>r.targetId],['Target type',r=>r.targetType|| (r.targetId?'user':'')],['Verification method',r=>label(r.verificationMethod)],['Verification reference',r=>r.verificationReference],['Reason',r=>r.reason],['Previous status',r=>label(r.previousStatus)],['New status',r=>label(r.newStatus)]]},
};
export const operationsPermission = name => name==='Overview'?'admin:access':formats[name]?.permission;

async function get(path,token,signal) {
  const response = await fetch('/api/v1/admin/operations/'+path,{credentials:'omit',cache:'no-store',headers:{Authorization:`Bearer ${token}`},signal});
  const body = await response.json().catch(()=>null);
  if(!response.ok || body?.success!==true) throw Object.assign(new Error(body?.message || 'Unable to load administrative data'),{status:response.status});
  return body.data;
}
function useData(path,token,reload,onUnauthorized) {
  const [result,setResult]=useState({path:null,data:null,error:''});
  useEffect(()=>{
    if(!path) return;
    const controller=new AbortController();
    setResult({path,data:null,error:''});
    get(path,token,controller.signal).then(data=>{if(!controller.signal.aborted)setResult({path,data,error:''});}).catch(error=>{
      if(controller.signal.aborted)return;
      if(error.status===401)onUnauthorized();
      else setResult({path,data:null,error:error.message});
    });
    return ()=>controller.abort();
  },[path,token,reload,onUnauthorized]);
  return result.path===path?result:{data:null,error:''};
}
function Overview({session,onUnauthorized}) {
  const [reload,setReload]=useState(0);
  const canRead=session.admin.permissions.includes('analytics:read');
  const {data,error}=useData(canRead?'overview':null,session.token,reload,onUnauthorized);
  const metrics=[['Registered users','users',Users],['Active accounts','activeUsers',Users],['Verified emails','verifiedEmails',ShieldCheck],['Suspended accounts','suspendedUsers',Users],['Host applications','hosts',House],['Activated hosts','activatedHosts',House],['Hosts pending activation','pendingHosts',House],['Registered chargers','chargers',BatteryCharging],['Chargers pending review','pendingChargers',BatteryCharging],['Approved chargers','approvedChargers',ShieldCheck]];
  return <><div className="ops-heading"><div><div className="eyebrow">ADMINISTRATION / OVERVIEW</div><h1>Control center</h1><p>Live WattHood platform overview.</p></div>{canRead&&<button className="ops-button" onClick={()=>setReload(x=>x+1)}><RefreshCw size={16}/> Refresh</button>}</div><section className="status-card"><ShieldCheck size={30}/><div><h2>Secure session active</h2><p>Role: {label(session.admin.role)}</p><p>Session expires: {date(session.expiresAt)}</p></div></section>{canRead?<>{error?<p className="error" role="alert">{error}</p>:!data?<p role="status">Loading live statistics…</p>:<><div className="ops-metrics">{metrics.map(([title,key,Icon])=><article className="panel ops-metric" key={key}><Icon size={20}/><small>{title}</small><strong>{data[key].toLocaleString('en-IN')}</strong></article>)}</div><p className="ops-note">Updated {date(data.asOf)}. Activated hosts have email verification; charger approval is separate. Archived chargers are excluded.</p></>}</>:<p>Analytics is not available for your assigned role.</p>}<section className="panel"><h2>Operations</h2><p>Use the sidebar to inspect the authorized directories. User status management is available for eligible driver accounts. Charger review and private evidence inspection are available to authorized reviewers. Booking and payment actions are not connected yet.</p></section></>;
}
function Directory({name,session,onUnauthorized}) {
  const config=formats[name];
  const [draft,setDraft]=useState(''),[query,setQuery]=useState(''),[filter,setFilter]=useState(''),[role,setRole]=useState(''),[page,setPage]=useState(1),[reload,setReload]=useState(0),[selected,setSelected]=useState(null);
  const [notice,setNotice]=useState('');
  const params=new URLSearchParams({page:String(page),limit:'20'});
  if(query)params.set('q',query); if(filter)params.set('status',filter); if(role)params.set('role',role);
  const path=config.endpoint+'?'+params.toString();
  const {data,error}=useData(path,session.token,reload,onUnauthorized);
  function resetPage(){setPage(1);setSelected(null);}
  return <><div className="ops-heading"><div><div className="eyebrow">ADMINISTRATION / {name.toUpperCase()}</div><h1>{name}</h1><p>{name==='Audit logs'?'Administrator authentication and user action history.':name==='Users'?'Live records · account status management':name==='Chargers'?'Live records · charger safety and review':'Live records · read-only directory'}</p></div><button className="ops-button" onClick={()=>{setSelected(null);setReload(x=>x+1);}}><RefreshCw size={16}/> Refresh</button></div>{notice&&<p className="user-status-message" role="status">{notice}</p>}<section className="panel"><form className="ops-filters" onSubmit={event=>{event.preventDefault();resetPage();setQuery(draft.trim());setReload(x=>x+1);}}>{config.search&&<label className="ops-search">Search<input value={draft} maxLength={100} placeholder={config.search} onChange={e=>setDraft(e.target.value)}/></label>}<label>{name==='Audit logs'?'Event':'Status'}<select value={filter} onChange={e=>{resetPage();setFilter(e.target.value);}}><option value="">All</option>{config.statuses.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>{name==='Users'&&<label>Role<select value={role} onChange={e=>{resetPage();setRole(e.target.value);}}><option value="">All</option>{['driver','pending_host','verified_host'].map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>}{config.search&&<button className="primary ops-submit"><Search size={16}/> Search</button>}<button type="button" className="ops-button" onClick={()=>{resetPage();setDraft('');setQuery('');setFilter('');setRole('');setReload(x=>x+1);}}>Clear</button></form>{error?<p className="error" role="alert">{error}</p>:!data?<p role="status">Loading records…</p>:<><p>{data.total.toLocaleString('en-IN')} matching records</p>{data.rows.length?<div className="ops-table-wrap" tabIndex={0} aria-label={`${name} table`}><table className="ops-table"><thead><tr>{config.columns.slice(0,5).map(([title])=><th key={title}>{title}</th>)}<th>Details</th></tr></thead><tbody>{data.rows.map(row=><tr key={row._id}>{config.columns.slice(0,5).map(([title,format])=><td key={title}>{format(row)??'—'}</td>)}<td><button className="ops-button" onClick={()=>{setNotice('');setSelected(row);}}>View</button></td></tr>)}</tbody></table></div>:<p>No matching records.</p>}<div className="ops-pagination"><button className="ops-button" disabled={page<=1} onClick={()=>{setSelected(null);setPage(x=>x-1);}}><ChevronLeft size={16}/> Previous</button><small>Page {page} of {Math.max(1,data.pages)}</small><button className="ops-button" disabled={page>=data.pages||page>=500} onClick={()=>{setSelected(null);setPage(x=>x+1);}}>Next <ChevronRight size={16}/></button></div>{data.pages>500&&<p className="ops-note">Narrow the search to browse more than 10,000 results.</p>}</>}</section>{selected&&data&&<section className="panel"><div className="ops-heading"><h2>Record details</h2><button className="ops-button" onClick={()=>setSelected(null)}>Close</button></div><dl className="ops-details">{config.columns.map(([title,format])=><div key={title}><dt>{title}</dt><dd>{format(selected)??'—'}</dd></div>)}<div><dt>Record ID</dt><dd>{selected._id}</dd></div>{selected.userId&&<div><dt>User ID</dt><dd>{selected.userId}</dd></div>}{selected.hostId&&<div><dt>Host ID</dt><dd>{selected.hostId}</dd></div>}</dl>{name==='Chargers'&&<ChargerReviewPanel row={selected} session={session} onUnauthorized={onUnauthorized} onChanged={message=>{setSelected(null);setNotice(message);setReload(x=>x+1);}}/>}{name==='Users'&&<UserStatusPanel key={selected._id+selected.updatedAt} row={selected} session={session} onUnauthorized={onUnauthorized} onChanged={message=>{setSelected(null);setNotice(message);setReload(x=>x+1);}}/>}</section>}</>;
}
export default function Operations({name,session,onUnauthorized}) {
  if(!session.admin.permissions.includes(operationsPermission(name)))return <p role="alert">You do not have permission to view this module.</p>;
  return name==='Overview'?<Overview session={session} onUnauthorized={onUnauthorized}/>:<Directory key={name} name={name} session={session} onUnauthorized={onUnauthorized}/>;
}
