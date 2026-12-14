import api from './api.js';
const config=(token,signal)=>({headers:{Authorization:`Bearer ${token}`},signal});
function data(response){if(response.data?.success!==true||!response.data.data)throw Error('Unexpected notification response');return response.data.data;}
export const notificationApi={
  list:async(token,params,signal)=>data(await api.get('/notifications',{...config(token,signal),params})),
  count:async(token,args,signal)=>data(await api.get('/notifications/unread-count',config(token,signal))),
  read:async(token,id,signal)=>{if(typeof id!=='string'||! /^[a-f0-9]{24}$/i.test(id))throw Error('Invalid notification ID');return data(await api.patch(`/notifications/${id}/read`,{},config(token,signal)));},
  readAll:async(token,args,signal)=>data(await api.patch('/notifications/read-all',{},config(token,signal))),
};
