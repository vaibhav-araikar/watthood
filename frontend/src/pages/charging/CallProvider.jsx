import {createContext,useContext,useEffect,useRef,useState} from 'react';
import useAuth from '../../hooks/useAuth.js';
import {bookingRequest} from '../../utils/authStore.js';
import {startVoice} from '../../utils/bookingVoice.js';
import {createCallManager} from '../../utils/callManager.js';
import {createCallAlerts} from '../../utils/callAlerts.js';
import {createCallView} from '../../utils/callView.js';
import './bookingCall.css';

const initial={enabled:false,notice:'Incoming calls appear while WattHood is open. Extra alerts are optional.'};
const Calls=createContext(null);
export const useCalls=()=>useContext(Calls);

export function CallProvider({children}){
  const {user,sessionGeneration,isAuthenticated,isVerified}=useAuth();
  const [busy,setBusy]=useState(false);
  const [prefs,setPrefs]=useState(initial);
  const [message,setMessage]=useState('');
  const state=useRef(null);
  const uid=user?.id;
  useEffect(()=>{
    setBusy(false);setPrefs(initial);setMessage('');
    if(!isAuthenticated||!isVerified||!uid)return;
    if(!window.isSecureContext || !crypto.randomUUID){
      setPrefs({enabled:false,notice:'Use a supported secure window for in-app calls.'});
      return;
    }
    let timer,manager;
    const hidden=()=>document.hidden;
    const context=()=>new AudioContext();
    const alerts=createCallAlerts({context,notify:window.Notification,hidden,focus:()=>window.focus()});
    const view=createCallView(document,action=>manager.act(action));
    manager=createCallManager({
      request:bookingRequest,voice:startVoice,alerts,context,hidden,
      render:(call,note)=>{
        clearTimeout(timer);
        setBusy(Boolean(call));view.render(call);
        setMessage(note||'');
        if(note)timer=setTimeout(()=>setMessage(''),4200);
      }
    });
    state.current={manager,alerts};
    const visibility=()=>manager.visibility();
    const hide=()=>manager.suspend();
    const show=()=>manager.resume();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    void manager.scan();
    return ()=>{
      state.current=null;clearTimeout(timer);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',show);
      manager.dispose();view.dispose();
    };
  },[uid,sessionGeneration,isAuthenticated,isVerified]);
  const value={
    busy,...prefs,
    dial:(id,role)=>state.current?.manager.dial(id,role),
    expand:()=>state.current?.manager.act('expand'),
    check:()=>state.current?.manager.scan(),
    alerts:async()=>{
      const owner=state.current;
      const next=await owner?.alerts.toggle();
      if(next&&owner===state.current)setPrefs(next);
    }
  };
  return <Calls.Provider value={value}>
    {children}
    {message&&<div className="whv-root whv-toast" role="status">{message}</div>}
  </Calls.Provider>;
}
