import api from './api.js';
import {kinds} from '../utils/driverCharging.js';
const config=(token,signal,headers={})=>({signal,timeout:30000,headers:{Authorization:`Bearer ${token}`,...headers}});
const data=r=>{if(r.data?.success!==true||!r.data.data)throw Error('Unexpected charging response');return r.data.data;};
const id=v=>{if(typeof v!=='string'||!/^[a-f0-9]{24}$/.test(v))throw Error('Invalid ID');return v;};
const root=v=>`/charging-sessions/${id(v)}`;
const reading=({sessionId,kind,readingId})=>{if(!kinds.includes(kind))throw Error('Invalid reading kind');return `${root(sessionId)}/readings/${kind}/${id(readingId)}`;};
export const chargingApi={
 recovery:async(t,a,s)=>data(await api.get(`/charging-sessions/by-booking/${id(a)}`,config(t,s))),
 checkIn:async(t,a,s)=>data(await api.post(`/bookings/${id(a.bookingId)}/check-in`,{revision:a.revision},config(t,s))),
 issue:async(t,a,s)=>data(await api.post(`${root(a.sessionId)}/authorization`,{revision:a.revision},config(t,s))),
 progress:async(t,a,s)=>data(await api.get(`${root(a.sessionId)}/progress`,config(t,s,{'X-Session-Revision':String(a.revision)}))),
 evidence:async(t,a,s)=>{const r=await api.get(`${reading(a)}/evidence`,{...config(t,s,{'X-Session-Revision':String(a.revision)}),responseType:'blob'});return {blob:r.data,digest:r.headers['x-evidence-digest'],readingWh:Number(r.headers['x-reading-wh'])};},
 verify:async(t,a,s)=>data(await api.patch(`${reading(a)}/verify`,{revision:a.revision,digest:a.digest,accepted:a.accepted},config(t,s))),
 verifyAuthorization:async(t,a,s)=>data(await api.post(`${root(a.sessionId)}/authorization/verify`,{revision:a.revision,token:a.token},config(t,s))),
 start:async(t,a,s)=>data(await api.post(`${root(a.sessionId)}/start`,{revision:a.revision},config(t,s))),
 submitReading:async(t,a,s)=>{if(!kinds.includes(a.kind))throw Error('Invalid reading kind');return data(await api.post(`${root(a.sessionId)}/readings/${a.kind}`,a.file,config(t,s,{'Content-Type':a.file.type,'X-Session-Revision':String(a.revision),'X-Reading-Wh':String(a.readingWh)})));},
 stop:async(t,a,s)=>data(await api.post(`${root(a.sessionId)}/stop`,{revision:a.revision},config(t,s))),
 complete:async(t,a,s)=>data(await api.post(`${root(a.sessionId)}/complete`,{revision:a.revision},config(t,s))),
};
