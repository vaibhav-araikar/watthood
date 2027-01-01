import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import {
  Zap,
  CarFront,
  BatteryCharging,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { discoveryReturn } from "../../utils/discoveryReturn.js";
import "./AuthLayout.css";

// Common layout for authentication pages
const AuthLayout = ({ children }) => {
  const { pathname, state, key } = useLocation();
  const navigate = useNavigate();
  const timer = useRef(null);
  const [leavingPath, setLeavingPath] = useState(null);
  const direction = pathname === "/register" ? "forward" : "backward";

  useEffect(() => {
    return () => {
      clearTimeout(timer.current);
      timer.current = null;
    };
  }, [pathname, key]);

  // Animate ordinary login/register link clicks, then navigate.
  const handleSwitch = (event) => {
    const link = event.target.closest("a[data-auth-switch]");
    if (
      !link ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      (link.target && link.target !== "_self")
    )
      return;
    const target = link.getAttribute("href");
    if (!["/login", "/register"].includes(target) || target === pathname)
      return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    event.preventDefault();
    if (timer.current !== null) return;
    setLeavingPath(key);
    timer.current = setTimeout(() => {
      timer.current = null;
      setLeavingPath(null);
      navigate(target, { state: discoveryReturn(state) });
    }, 160);
  };

  return (
    <main className="wh-auth">
      <div className="wh-auth-ambient" aria-hidden="true" />
      <div className="wh-auth-shell">
        {/* Left branding section */}
        <aside className="wh-auth-brand">
          <Link to="/" className="wh-auth-logo">
            <Zap size={29} /> <span>WattHood</span>
          </Link>
          {/* EV charging illustration */}
          <div className="wh-auth-art" aria-hidden="true">
            {/* <span className="wh-art-word">CHARGE</span> */}
            <div className="wh-orbit" />
            <div className="wh-orb">
              <div className="wh-orb-icons">
                <CarFront size={67} strokeWidth={1.4} />
                <BatteryCharging size={51} strokeWidth={1.4} />
              </div>
            </div>
            <div className="wh-float wh-float-top">
              <Zap size={23} />
            </div>
            <div className="wh-float wh-float-bottom">
              <MapPin size={23} />
            </div>
          </div>
          {/* Brand information */}
          <div className="wh-brand-copy">
            <h1>
              Power Together.
              <br />
              <span>Drive Further.</span>
            </h1>
            <p>
              Connect with nearby EV charging hosts. Charge locally and drive
              confidently with a community-powered charging network.
            </p>
            <div className="wh-brand-note">
              <ShieldCheck size={18} /> Community-powered EV charging
            </div>
          </div>
          <p className="wh-auth-footer">
            © {new Date().getFullYear()} WattHood. All rights reserved.
          </p>
        </aside>
        {/* Right authentication section */}
        <section className="wh-auth-right">
          <div className="wh-auth-inner">
            {/* Mobile branding */}
            <Link to="/" className="wh-auth-logo wh-mobile-logo">
              <Zap size={28} /> WattHood
            </Link>
            <div onClickCapture={handleSwitch}>
              <div
                key={pathname}
                className={`wh-auth-stage wh-${direction} ${leavingPath === key ? "wh-leaving" : ""}`}
              >
                {children ?? <Outlet />}
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};
export default AuthLayout;
