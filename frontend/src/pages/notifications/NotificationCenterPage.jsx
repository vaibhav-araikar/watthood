import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router';
import {Bell,CheckCheck,RefreshCw} from 'lucide-react';
import useAuth from '../../hooks/useAuth.js';
import {notificationRequest} from '../../utils/authStore.js';
import {notificationParams,parseNotificationPage,parseNotification,parseCount,parseUpdated,mergeNotifications,notificationText,notificationLink,notificationError} from '../../utils/notificationCenter.js';
import {bookingDate} from '../../utils/bookingHistory.js';
import './NotificationCenterPage.css';
export default function NotificationCenterPage(){
  const {user,sessionGeneration}=useAuth();
  return <Center key={`${user?.id}:${sessionGeneration}`}/>;
}
function Center(){
  const [unread,setUnread]=useState(false),[generation,setGeneration]=useState(0);
  return <main className="wh-notification-center"><Link to="/">← Home</Link><header><div><h1>Notifications</h1><p>Stay updated with your charging reservations.</p></div><Link to="/account/notifications">Preferences</Link></header><div className="wh-notification-controls"><div role="group" aria-label="Notification filter"><button aria-pressed={!unread} onClick={()=>setUnread(false)}>All</button><button aria-pressed={unread} onClick={()=>setUnread(true)}>Unread</button></div><button onClick={()=>setGeneration(v=>v+1)}><RefreshCw size={16}/> Refresh</button></div><Results key={`${unread}:${generation}`} unread={unread}/></main>;
}
function Results({unread}){
  const [rows,setRows]=useState([]),[cursor,setCursor]=useState(null),[count,setCount]=useState(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const active=useRef(null);
  async function run(operation,next=null){
    if(active.current)return;
    const controller=new AbortController();active.current=controller;setBusy(true);setError('');setNotice('');
    const request=(name,args)=>notificationRequest(name,args,controller.signal);
    try{
      if(operation==='read'){
        const updated=parseNotification(await request('read',next));
        if(updated.id!==next||!updated.readAt)throw Error('Unexpected read response');
        if(controller.signal.aborted)return;
        setRows(old=>unread?old.filter(row=>row.id!==next):old.map(row=>row.id===next?updated:row));
        setNotice('Notification marked as read.');
      }else if(operation==='readAll'){
        parseUpdated(await request('readAll',null));
        if(controller.signal.aborted)return;
        setNotice('Notifications marked as read.');
      }
      if(operation==='list'||operation==='readAll'){
        const after=operation==='list'?next:null;
        const page=parseNotificationPage(await request('list',notificationParams(unread,after)));
        if(controller.signal.aborted)return;
        if(after&&page.nextCursor===after)throw Error('Repeated cursor');
        setRows(old=>after?mergeNotifications(old,page.notifications):page.notifications);setCursor(page.nextCursor);setLoaded(true);
      }
      try{const value=parseCount(await request('count',null));if(!controller.signal.aborted)setCount(value);}
      catch(e){if(!controller.signal.aborted)setCount(null);}
    }catch(e){if(!controller.signal.aborted){setError(notificationError(e));if(operation!=='list')setCount(null);}}
    finally{if(active.current===controller){active.current=null;if(!controller.signal.aborted)setBusy(false);}}
  }
  useEffect(()=>{run('list');return()=>{active.current?.abort();active.current=null;};},[]);
  return <section aria-busy={busy} aria-label="Notification history"><div className="wh-notification-controls"><p>{count===null?'Unread count unavailable':`${count} unread`}</p><button disabled={busy||count===null||count===0} onClick={()=>run('readAll')}><CheckCheck size={17}/> Mark all as read</button></div>
    {notice&&<p role="status">{notice}</p>}{error&&<div role="alert" className="wh-notification-error">{error} <button disabled={busy} onClick={()=>run('list')}>Reload</button></div>}
    {loaded&&!rows.length&&!error&&<div className="wh-notification-empty"><Bell size={32}/><h2>{unread?'No unread notifications':'No notifications yet'}</h2><p>Booking updates will appear here.</p></div>}
    {rows.map(row=>{const copy=notificationText(row),link=notificationLink(row);return <article key={row.id} className={`wh-notification-row ${row.readAt?'':'wh-notification-unread'}`}><Bell size={21} aria-hidden="true"/><div><h2>{copy.title}</h2><p>{copy.description}</p><small>{bookingDate(row.createdAt)} IST · {row.readAt?'Read':'Unread'}</small><div className="wh-notification-actions">{link&&<Link to={link}>View booking</Link>}{!row.readAt&&<button disabled={busy} onClick={()=>run('read',row.id)}>Mark as read</button>}</div></div></article>;})}
    {busy&&<p role="status">Loading notifications…</p>}{loaded&&cursor&&!error&&<button disabled={busy} onClick={()=>run('list',cursor)}>Load more</button>}
  </section>;
}
