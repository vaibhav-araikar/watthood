import api from './api.js';
const config=(token,signal)=>({headers:{Authorization:`Bearer ${token}`},signal});
const data=response=>{if(response.data?.success!==true||!response.data.data)throw Error('Unexpected booking response');return response.data.data;};
export const bookingApi={
  details:async(token,id,signal)=>data(await api.get(`/discovery/chargers/${encodeURIComponent(id)}`,config(token,signal))).charger,
  availability:async(token,{id,...params},signal)=>data(await api.get(`/bookings/chargers/${encodeURIComponent(id)}/availability`,{...config(token,signal),params})),
  history:async(token,params,signal)=>data(await api.get('/bookings',{...config(token,signal),params})),
  create:async(token,body,signal)=>data(await api.post('/bookings',body,config(token,signal))),
};
