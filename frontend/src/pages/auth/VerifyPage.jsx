import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router";
import { ShieldCheck, Mail, Smartphone, CheckCircle2, ArrowRight, LoaderCircle } from "lucide-react";
import useAuth from "../../hooks/useAuth.js";
import { getAccessToken } from "../../utils/authStore.js";
import { requestOtp, verifyOtp } from "../../services/otp.service.js";
import { getAuthError } from "../../services/auth.service.js";
import { AuthError, AuthLoading } from "../../components/auth/AuthFields.jsx";
import "./VerifyPage.css";

const formatTime = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
const secondsLeft = (deadline, now) => Math.max(0, Math.ceil((deadline - now) / 1000));

// Keep each channel's challenge separate and never store OTPs in browser storage.
const VerificationForm = ({ user, channel, restoreSession, logout }) => {
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const inFlight = useRef(false);
  const inputRef = useRef(null);
  const isEmail = channel === "email";
  const destination = isEmail ? user.email : user.phone;
  const cooldown = secondsLeft(resendAt, now);
  const expiresIn = challenge ? secondsLeft(challenge.expiresAt, now) : 0;
  const completeCount = Number(Boolean(user.emailVerified)) + Number(Boolean(user.phoneVerified));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (challenge && !busy && !needsRefresh) inputRef.current?.focus();
  }, [challenge, busy, needsRefresh]);

  const runAction = async (name, action) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(name);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (err) {
      if (err.response?.status === 401) {
        setNeedsRefresh(true);
        setError("Your access token expired or the session was revoked. Refresh your session before continuing.");
      } else {
        setError(getAuthError(err));
      }
      // Respect server cooldown even after the page has been reloaded.
      if (err.response?.status === 429 && name === "send") {
        const retryAfter = Number(err.response.headers?.["retry-after"]);
        const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
        setResendAt(Date.now() + seconds * 1000);
        setNow(Date.now());
      }
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  };

  const handleSend = () => runAction("send", async () => {
    const response = await requestOtp(channel, getAccessToken());
    const data = response.data ?? response;
    const expiry = Date.parse(data.expiresAt);
    if (!data.challengeId || !Number.isFinite(expiry)) throw new Error("Invalid verification challenge response");
    const sentAt = Date.now();
    setChallenge({ id: data.challengeId, expiresAt: expiry });
    setOtp("");
    setResendAt(sentAt + 60_000);
    setNow(sentAt);
    setNotice("Verification code requested. In local development, check the backend terminal for the test code.");
  });

  // Refresh the access token after verification so its scope matches the account.
  const refreshVerificationState = async () => {
    const refreshedUser = await restoreSession();
    if (!refreshedUser) throw new Error("Session could not be restored. Please retry or sign in again.");
    setNeedsRefresh(false);
    setNotice("Account status refreshed.");
  };

  const handleVerify = (event) => {
    event.preventDefault();
    if (!challenge || expiresIn === 0 || !/^\d{6}$/.test(otp)) return;
    void runAction("verify", async () => {
      try {
        await verifyOtp(channel, challenge.id, otp, getAccessToken());
      } finally {
        setOtp("");
      }
      setChallenge(null);
      setNeedsRefresh(true);
      await refreshVerificationState();
    });
  };

  return (
    <div className="wh-verify-page">
      {/* Verification heading */}
      <div className="wh-verify-symbol"><ShieldCheck size={26} aria-hidden="true" /></div>
      <div className="wh-auth-heading">
        <h2>Verify your account</h2>
        <p>Complete two steps to unlock WattHood's account features.</p>
      </div>
      <div className="wh-verify-progress" role="progressbar" aria-label="Account verification" aria-valuemin={0} aria-valuemax={2} aria-valuenow={completeCount}>
        <span className={completeCount >= 1 ? "wh-verified-bar" : ""} />
        <span className={completeCount >= 2 ? "wh-verified-bar" : ""} />
      </div>
      <p className="wh-verify-count">{completeCount} of 2 steps completed</p>
      {/* Email and mobile verification status */}
      <div className="wh-verify-steps">
        {[{ key: "email", label: "Email address", verified: user.emailVerified, Icon: Mail }, { key: "phone", label: "Mobile number", verified: user.phoneVerified, Icon: Smartphone }].map(({key, label, verified, Icon}) => (
          <div key={key} className={`wh-verify-step ${channel === key ? "wh-current-step" : ""}`}>
            <Icon size={19} aria-hidden="true" />
            <span>{label}</span>
            <span className="wh-step-status">{verified ? <><CheckCircle2 size={16} aria-hidden="true" /> Verified</> : channel === key ? "Current step" : "Pending"}</span>
          </div>
        ))}
      </div>
      <AuthError message={error} />
      {notice && <p className="wh-verify-notice" role="status">{notice}</p>}
      <div className="wh-verify-destination">
        <h3>Verify your {isEmail ? "email" : "mobile number"}</h3>
        <p>Request a code for <strong>{destination}</strong>.</p>
      </div>
      {needsRefresh ? (
        <button type="button" className="wh-auth-button wh-verify-wide" disabled={Boolean(busy)} onClick={() => runAction("refresh", refreshVerificationState)}>{busy ? "Refreshing..." : "Refresh session"}</button>
      ) : (
        <>
          {challenge && (
            <form className="wh-auth-form" onSubmit={handleVerify}>
              {/* One accessible input supports pasting all six digits */}
              <div className="wh-field wh-otp-field">
                <label htmlFor="verification-code">6-digit verification code</label>
                <input ref={inputRef} id="verification-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} placeholder="000000" onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} disabled={Boolean(busy) || expiresIn === 0} required />
              </div>
              <p className="wh-verify-timer">{expiresIn > 0 ? `Code expires in ${formatTime(expiresIn)}` : "Code expired. Request another code."}</p>
              <button type="submit" className="wh-auth-button" disabled={Boolean(busy) || otp.length !== 6 || expiresIn === 0}>{busy === "verify" ? <><LoaderCircle size={18} className="wh-spin" />Verifying...</> : <>Verify code <ArrowRight size={18} /></>}</button>
            </form>
          )}
          <button type="button" className={challenge ? "wh-verify-secondary" : "wh-auth-button wh-verify-wide"} disabled={Boolean(busy) || cooldown > 0} onClick={handleSend}>
            {busy === "send" ? "Requesting code..." : cooldown > 0 ? `Resend in ${formatTime(cooldown)}` : challenge ? "Resend code" : "Send verification code"}
          </button>
        </>
      )}
      <p className="wh-auth-switch">Wrong account? <button className="wh-verify-link" type="button" disabled={Boolean(busy)} onClick={() => runAction("logout", logout)}>Sign out</button></p>
    </div>
  );
};

const VerifyPage = () => {
  const { user, status, isLoading, isAuthenticated, isVerified, error, restoreSession, logout } = useAuth();
  const [retrying, setRetrying] = useState(false);
  if (isLoading) return <AuthLoading />;
  if (status === "error") return <div className="wh-verify-page"><div className="wh-auth-heading"><h2>Session unavailable</h2><p>Reconnect to continue verification.</p></div><AuthError message={error} /><button className="wh-auth-button wh-verify-wide" disabled={retrying} onClick={async () => {setRetrying(true); try {await restoreSession();} finally {setRetrying(false);}}}>{retrying ? "Retrying..." : "Retry session"}</button><p className="wh-auth-switch"><Link className="wh-auth-link" to="/login">Back to sign in</Link></p></div>;
  if (!isAuthenticated || !user) return <Navigate to="/login" replace />;
  if (isVerified) return <Navigate to="/" replace />;
  const channel = user.emailVerified ? "phone" : "email";
  return <VerificationForm key={`${user.id}:${channel}`} user={user} channel={channel} restoreSession={restoreSession} logout={logout} />;
};

export default VerifyPage;
