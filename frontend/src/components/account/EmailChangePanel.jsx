import { useEffect, useRef, useState } from "react";
import { Mail, ShieldCheck, LoaderCircle } from "lucide-react";
import useAuth from "../../hooks/useAuth.js";
import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";
import { getAuthError } from "../../services/auth.service.js";
import { requestAccountEmailChange, verifyAccountEmailChange } from "../../utils/authStore.js";
import "./EmailChangePanel.css";

const secondsUntil = (time, now) => Math.max(0, Math.ceil((time - now) / 1000));

const EmailChangePanel = () => {
  const { user } = useAuth();
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [currentOtp, setCurrentOtp] = useState("");
  const [newOtp, setNewOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [now, setNow] = useState(Date.now());
  const lock = useRef(false);
  const requestRef = useRef(null);
  const mounted = useRef(false);
  const dirty = Boolean(newEmail || password || challenge || currentOtp || newOtp);
  useUnsavedChanges(dirty || busy);

  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
      requestRef.current?.abort();
    };
  }, []);

  const resetCodes = () => {
    setChallenge(null);
    setCurrentOtp("");
    setNewOtp("");
    setPassword("");
  };

  const cancel = () => {
    if (lock.current) return;
    resetCodes();
    setNewEmail("");
    setError("");
  };

  const run = async (action) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (err) {
      if (!mounted.current) return;
      const response = err.response?.data;
      const retry = Number(response?.retryAfter);
      if (Number.isFinite(retry) && retry > 0) setCooldown(Date.now() + retry * 1000);
      const attempts = response?.remainingAttempts;
      setError(`${getAuthError(err)}${Number.isInteger(attempts) ? ` Remaining attempts: ${attempts}.` : ""}`);
      if (["EMAIL_CHANGE_INVALID", "EMAIL_CHANGE_ATTEMPTS", "EMAIL_UNAVAILABLE"].includes(response?.code) || attempts === 0) resetCodes();
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const sendCodes = (event) => {
    event.preventDefault();
    run(async () => {
      const controller = new AbortController();
      requestRef.current = controller;
      try {
        const response = await requestAccountEmailChange({ newEmail: newEmail.trim(), currentPassword: password }, controller.signal);
        if (!mounted.current) return;
        const data = response?.data;
        if (response?.success !== true || !data?.challengeId || !Number.isFinite(Date.parse(data.expiresAt)) || !Number.isFinite(Date.parse(data.resendAvailableAt))) {
          throw new Error("Unexpected email change response.");
        }
        setChallenge(data);
        setCooldown(Date.parse(data.resendAvailableAt));
        setCurrentOtp("");
        setNewOtp("");
      } finally {
        requestRef.current = null;
        if (mounted.current) setPassword("");
      }
    });
  };

  const verify = (event) => {
    event.preventDefault();
    run(async () => {
      // Do not abort a final mutation after it reaches the server
      await verifyAccountEmailChange({ challengeId: challenge.challengeId, currentEmailOtp: currentOtp, newEmailOtp: newOtp });
    });
  };

  const wait = secondsUntil(cooldown, now);
  const remaining = challenge ? secondsUntil(Date.parse(challenge.expiresAt), now) : 0;
  const validCodes = /^\d{6}$/.test(currentOtp) && /^\d{6}$/.test(newOtp);

  return (
    <section className="wh-email-change">
      <div className="wh-security-section-heading">
        <Mail size={21} />
        <div><h3>Change email address</h3><p>Verify both email addresses to keep your account secure.</p></div>
      </div>
      <p className="wh-email-current">Current email: <strong>{user?.email}</strong></p>
      {!challenge ? (
        <form className="wh-security-form" onSubmit={sendCodes} aria-busy={busy}>
          <label className="wh-email-field">New email address
            <input type="email" autoComplete="email" maxLength={254} required disabled={busy} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} />
          </label>
          <label className="wh-email-field">Current password
            <input type="password" autoComplete="current-password" required maxLength={72} disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <div className="wh-security-notice"><ShieldCheck size={20} /><div><strong>Account protection</strong><p>Changing your email signs you out of all devices. Your account and registered chargers stay intact.</p></div></div>
          <div className="wh-security-actions">
            <button type="button" className="wh-security-cancel" onClick={cancel} disabled={busy || !dirty}>Cancel</button>
            <button type="submit" className="wh-security-save" disabled={busy || !newEmail.trim() || !password || wait > 0}>
              {busy && <LoaderCircle size={18} className="wh-route-spinner" />}
              {busy ? "Sending codes..." : wait ? `Request again in ${wait}s` : "Send verification codes"}
            </button>
          </div>
        </form>
      ) : (
        <form className="wh-security-form" onSubmit={verify} aria-busy={busy}>
          <p>Enter the two different codes sent to your current email and <strong>{newEmail}</strong>.</p>
          <label className="wh-email-field">Current email code
            <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} value={currentOtp} onChange={(event) => setCurrentOtp(event.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="wh-email-field">New email code
            <input inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} required disabled={busy} value={newOtp} onChange={(event) => setNewOtp(event.target.value.replace(/\D/g, ""))} />
          </label>
          <p>{remaining ? `Codes expire in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}` : "Codes expired. Request new codes."}</p>
          <div className="wh-security-actions">
            <button type="button" className="wh-security-cancel" disabled={busy} onClick={cancel}>Cancel</button>
            <button type="submit" className="wh-security-save" disabled={busy || !validCodes || !remaining}>{busy ? "Verifying..." : "Verify & change email"}</button>
          </div>
          <button type="button" className="wh-security-cancel" disabled={busy || wait > 0} onClick={() => { resetCodes(); setError(""); }}>
            {wait ? `Request new codes in ${wait}s` : "Request new codes"}
          </button>
        </form>
      )}
      {error && <div role="alert" className="wh-security-feedback wh-security-feedback--error">{error}</div>}
      <p className="wh-email-recovery">Lost access to your current email? Contact support for identity-assisted recovery. A new email alone cannot authorize an account transfer.</p>
    </section>
  );
};

export default EmailChangePanel;
