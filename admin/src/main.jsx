import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ShieldCheck, Zap, LayoutDashboard, Users, House, BatteryCharging, CalendarClock, Wallet, ChartNoAxesCombined, ClipboardList, LogOut, Menu, X, LockKeyhole } from 'lucide-react';
import './styles.css';

// Admin access tokens exist only in memory. No localStorage, sessionStorage or customer cookies.
async function request(path, { token, method = 'GET', body, signal } = {}) {
  const response = await fetch(`/api/v1/admin/auth${path}`, { method, credentials: 'omit', cache: 'no-store', signal, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success !== true) throw Object.assign(new Error(data?.message || 'Admin service unavailable'), { status: response.status });
  return data.data;
}

function App() {
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [menu, setMenu] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const token = session?.token;
  const expiresAt = session?.expiresAt;
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const identity = generation.current;
    const expire = () => { if (generation.current === identity) { generation.current++; setSession(null); setError('Admin session ended. Please sign in again.'); } };
    const verify = async () => {
      try { const data = await request('/me', { token, signal: controller.signal }); if (!controller.signal.aborted && generation.current === identity) setSession(old => old?.token === token ? { ...old, admin: data.admin } : old); }
      catch (e) { if (!controller.signal.aborted && [401,403,404].includes(e.status)) expire(); }
    };
    const timer = setTimeout(expire, Math.max(0, new Date(expiresAt).getTime() - Date.now()));
    const interval = setInterval(verify, 30000);
    window.addEventListener('focus', verify);
    return () => { controller.abort(); clearTimeout(timer); clearInterval(interval); window.removeEventListener('focus', verify); };
  }, [token, expiresAt]);
  async function login(event) {
    event.preventDefault(); if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { const result = await request('/login', { method:'POST', body:{email,password,otp} }); generation.current++; setSession(result); }
    catch (e) { setError(e.message); }
    finally { setPassword(''); setOtp(''); setBusy(false); lock.current=false; }
  }
  async function logout() {
    if (lock.current) return;
    lock.current=true; setBusy(true); setError('');
    try { await request('/logout', { method:'POST', token }); }
    catch (e) { if (![401,403,404].includes(e.status)) setError('Signed out locally. Server revocation could not be confirmed; token expires within 30 minutes.'); }
    finally { generation.current++; setSession(null); setMenu(false); setBusy(false); lock.current=false; }
  }
  const brand = <div className="brand"><span className="brand-icon"><Zap size={25}/></span><div><strong>WattHood</strong><small>ADMIN CONTROL CENTER</small></div></div>;
  if (!session) return <main className="login-shell"><section className="login-card">{brand}<div className="login-intro"><ShieldCheck size={35}/><h1>Administrator sign in</h1><p>Restricted access. Use your dedicated admin account and authenticator code.</p></div><form onSubmit={login}><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254}/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label><label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))} required/></label>{error&&<p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in securely'}</button></form><p className="notice"><LockKeyhole size={16}/> Local development · no public admin registration</p></section></main>;
  const modules = [['Overview',LayoutDashboard],['Users',Users],['Hosts',House],['Chargers',BatteryCharging],['Bookings',CalendarClock],['Payments',Wallet],['Analytics',ChartNoAxesCombined],['Audit logs',ClipboardList]];
  return <div className="admin-shell"><header>{brand}<button className="menu" aria-label={menu?'Close menu':'Open menu'} aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button><span className="header-name">{session.admin.name}</span></header><aside className={menu?'sidebar open':'sidebar'} aria-label="Admin navigation"><nav>{modules.map(([name,Icon],i)=><button key={name} disabled={i!==0} aria-current={i===0?'page':undefined} className={i===0?'active':''}><Icon size={19}/><span>{name}</span>{i!==0&&<small>Planned</small>}</button>)}</nav><button className="logout" onClick={logout} disabled={busy}><LogOut size={19}/> {busy?'Signing out…':'Sign out'}</button></aside><main className="workspace"><div className="eyebrow">ADMINISTRATION / OVERVIEW</div><h1>Control center</h1><p>Welcome, {session.admin.name}. Your administrative session is active.</p><section className="status-card"><ShieldCheck size={30}/><div><h2>Secure session active</h2><p>Password and authenticator verification completed.</p><p>Role: {session.admin.role.replaceAll('_',' ')}</p><p>Session expires: {new Date(expiresAt).toLocaleTimeString()}</p></div></section><section className="panel"><h2>Platform modules</h2><p>Live data and administrative actions will be connected in the next batch. No sample statistics are displayed as real data.</p><div className="module-grid">{modules.slice(1).map(([name,Icon])=><article key={name}><Icon size={23}/><strong>{name}</strong><small>Not connected</small></article>)}</div></section></main></div>;
}
createRoot(document.getElementById('root')).render(<App/>);
