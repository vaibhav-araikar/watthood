import api from './api.js';
const config=(token,signal)=>({headers:{Authorization:`Bearer ${token}`},signal});
const data=response=>{if(response.data?.success!==true||!response.data.data)throw Error('Unexpected booking response');return response.data.data;};
const requireLocalContact=()=>{
  const local=url=>['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&
    ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password;
  if(!import.meta.env.DEV || import.meta.env.VITE_BOOKING_CONTACT!=='true' ||
     !local(window.location)||!local(new URL(api.defaults.baseURL||'/',window.location.href)))throw Error('Local only');
};
const contactPath=id=>{
  requireLocalContact();
  if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))throw Error('Invalid booking');
  return '/bookings/'+id+'/contact';
};
const contactConfig=(token,tab,signal)=>({signal,timeout:4500,headers:{Authorization:`Bearer ${token}`,'X-WattHood-Tab':tab}});
export const bookingApi={
  callInbox:async(token,{tab},signal)=>{
    requireLocalContact();
    return data(await api.get('/bookings/calls/incoming',contactConfig(token,tab,signal)));
  },
  contact:async(token,{id,tab,command},signal)=>{
    const url=contactPath(id),opts=contactConfig(token,tab,signal);
    return data(command?await api.post(url,command,opts):await api.get(url,opts));
  },
  voiceFrame:async(token,{id,tab,callId,frame},signal)=>{
    const opts=contactConfig(token,tab,signal);
    const r=await api.post(contactPath(id)+'/audio',frame,{...opts,timeout:2500,responseType:'arraybuffer',
      headers:{...opts.headers,'Content-Type':'application/octet-stream','X-WattHood-Call':callId}});
    if(r.status===204)return null;
    if(r.status!==200||r.data?.byteLength!==12800)throw Error('Voice unavailable');
    return r.data;
  },
  details:async(token,id,signal)=>data(await api.get(`/discovery/chargers/${encodeURIComponent(id)}`,config(token,signal))).charger,
  availability:async(token,{id,...params},signal)=>data(await api.get(`/bookings/chargers/${encodeURIComponent(id)}/availability`,{...config(token,signal),params})),
  history:async(token,params,signal)=>data(await api.get('/bookings',{...config(token,signal),params})),
  bookingDetails:async(token,id,signal)=>data(await api.get(`/bookings/${encodeURIComponent(id)}`,config(token,signal))),
  location:async(token,id,signal)=>data(await api.get(`/bookings/${encodeURIComponent(id)}/location`,config(token,signal))),
  cancel:async(token,{id,revision},signal)=>data(await api.patch(`/bookings/${encodeURIComponent(id)}/cancel`,{revision},config(token,signal))),
  hostAction:async(token,{id,revision,action},signal)=>{
    if(!['accept','reject','cancel'].includes(action))throw Error('Invalid host action');
    return data(await api.patch(`/bookings/${encodeURIComponent(id)}/${action}`,{revision},config(token,signal)));
  },
  create:async(token,body,signal)=>data(await api.post('/bookings',body,config(token,signal))),
};
