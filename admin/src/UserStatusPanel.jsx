import React,{useRef,useState} from 'react';
import {ShieldCheck,ShieldAlert} from 'lucide-react';
import './user-status.css';

export default function UserStatusPanel({row,session,onUnauthorized,onChanged}) {
  const [reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const running=useRef(false);
  if (!session.admin.permissions.includes('users:manage')) return null;
  if(!['driver','pending_host','verified_host'].includes(row.role)||!['active','suspended'].includes(row.accountStatus)||!row.updatedAt) return <p className="ops-note">Status changes are unavailable for this account state.</p>;
  const hostMode=row.role!=='driver';
  const nextStatus=row.accountStatus==='active'?'suspended':'active';
  const suspend=nextStatus==='suspended';
  async function submit(event) {
    event.preventDefault();
    if(running.current||!confirmed||reason.trim().length<10)return;
    running.current=true;setBusy(true);setError('');
    try {
      const response=await fetch('/api/v1/admin/operations/users/'+encodeURIComponent(row._id)+(hostMode?'/host-status':'/status'),{method:'PATCH',credentials:'omit',cache:'no-store',headers:{Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'},body:JSON.stringify({status:nextStatus,reason:reason.trim(),expectedUpdatedAt:row.updatedAt})});
      const body=await response.json().catch(()=>null);
      if(response.status===401){onUnauthorized();return;}
      if(!response.ok||body?.success!==true)throw new Error(body?.message||'Status change failed. Refresh before trying again.');
      onChanged(suspend?`Account suspended. Previous sessions revoked.${hostMode?' Chargers suspended: '+body.data.affectedChargers+'.':''}`:hostMode?'Host account reactivated. Suspended chargers require fresh review.':'Account reactivated. The user must sign in again.');
    } catch(e){setError(e.message);} finally{running.current=false;setBusy(false);}
  }
  return <form className="user-status-form" onSubmit={submit}>
    <h3>{suspend?<ShieldAlert size={20}/>:<ShieldCheck size={20}/>} {suspend?'Suspend account':'Reactivate account'}</h3>
    <p>{suspend?'Sign-in and protected account access will be blocked. Existing sessions and pending verification challenges will be revoked.':'Restore account access without restoring old sessions or verification challenges.'}</p>
    {hostMode&&<p className="ops-note">{suspend?'Approved chargers will be suspended and taken offline. Occupied equipment blocks this action.':'Reactivation does not restore charger approvals or availability. Reopen and submit equipment for fresh review.'}</p>}
    <label>Reason for administrative action<textarea required minLength={10} maxLength={300} rows={3} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder="Document the reason (10–300 characters)"/></label>
    <label className="user-status-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I confirm this action for the selected account.</label>
    {error&&<p role="alert" className="error">{error}</p>}
    <button className={suspend?'ops-button user-status-danger':'primary'} disabled={busy||!confirmed||reason.trim().length<10}>{busy?'Saving…':suspend?'Suspend account':'Reactivate account'}</button>
  </form>;
}
