import {useEffect,useState} from 'react';
import {Link} from 'react-router';
import {Bell} from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import {notificationRequest} from '../../utils/authStore.js';
import {parseCount} from '../../utils/notificationCenter.js';
import './NotificationBell.css';
export default function NotificationBell(){
  const {user,sessionGeneration,isVerified,isAuthenticated}=useAuth();
  if(!isVerified||!isAuthenticated||!user?.id)return null;
  return <SessionBell key={`${user.id}:${sessionGeneration}`}/>;
}
function SessionBell(){
  const [count,setCount]=useState(null);
  useEffect(()=>{
    let stopped=false,controller=null,timer;
    async function poll(){
      if(stopped)return;
      let delay=120000;
      if(document.visibilityState==='visible'){
        controller=new AbortController();
        try{const result=parseCount(await notificationRequest('count',null,controller.signal));if(!stopped)setCount(result);}
        catch(error){if(!stopped)setCount(null);if([404,403,401,429].includes(error?.response?.status))delay=900000;}
      }
      if(!stopped)timer=setTimeout(poll,delay);
    }
    poll();return()=>{stopped=true;clearTimeout(timer);controller?.abort();};
  },[]);
  return <Link to="/notifications" className="wh-notification-bell" aria-label={count===null?'Notifications':`Notifications, ${count} unread`}><Bell size={19} aria-hidden="true"/><span>Notifications</span>{count>0&&<span className="wh-notification-badge">{count>99?'99+':count}</span>}</Link>;
}
