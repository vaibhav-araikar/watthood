import { useEffect, useRef, useState } from "react";
import { Mail, ShieldCheck, LoaderCircle } from "lucide-react";
import { requestHostActivationOtp, verifyHostActivationOtp } from "../../utils/authStore.js";
import { getHostError } from "../../services/host.service.js";
import "./HostOtpVerification.css";

const HostOtpVerification = ({ onActivated }) => {
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const requestRef = useRef(null);

  // Update countdown without sending automatic emails
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      requestRef.current?.abort();
    };
  }, []);

  const cooldown = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const remaining = challenge ? Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000)) : 0;

  const run = async (operation) => {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      const data = error.response?.data;
      if (Number.isFinite(data?.retryAfter) && data.retryAfter > 0) {
        setResendAt(Date.now() + data.retryAfter * 1000);
      }
      if (["HOST_OTP_INVALID_CHALLENGE", "HOST_OTP_ATTEMPTS_EXCEEDED", "HOST_OTP_DELIVERY_FAILED"].includes(data?.code)) {
        setChallenge(null);
        setOtp("");
      }
      setError(getHostError(error) + (Number.isInteger(data?.remainingAttempts)
        ? ` Attempts remaining: ${data.remainingAttempts}.` : ""));
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  };

  const sendCode = () => run(async (signal) => {
    const data = await requestHostActivationOtp(signal);
    if (signal.aborted) return;
    setChallenge(data);
    setOtp("");
    setResendAt(Date.parse(data.resendAvailableAt));
    setNow(Date.now());
    setNotice("Verification code sent to your registered email. Check your inbox and spam folder.");
  });

  const verifyCode = (event) => {
    event.preventDefault();
    if (!challenge || remaining === 0 || !/^\d{6}$/.test(otp)) return;
    run(async (signal) => {
      const result = await verifyHostActivationOtp({ challengeId: challenge.challengeId, otp }, signal);
      if (!signal.aborted) await onActivated(result);
    });
  };

  return (
    <section className="wh-host-otp" aria-busy={busy}>
      <div className="wh-host-otp-heading">
        <Mail size={26} />
        <div>
          <h3>Activate your host account</h3>
          <p>Verify the email already registered with WattHood. This unlocks charger registration, not charger safety approval.</p>
        </div>
      </div>
      {error && <div className="wh-host-message is-error" role="alert">{error}</div>}
      {notice && <div className="wh-host-message is-success" role="status">{notice}</div>}
      {challenge && (
        <form onSubmit={verifyCode} className="wh-host-otp-form">
          <label className="wh-host-field">
            Six-digit verification code
            <input type="text" inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{6}" maxLength={6} required disabled={busy || remaining === 0}
              value={otp} onChange={(event) => setOtp(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />
          </label>
          <p className="wh-host-hint">{remaining > 0
            ? `Code expires in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`
            : "Code expired. Request a new code."}</p>
          <button type="submit" className="wh-host-primary" disabled={busy || remaining === 0 || otp.length !== 6}>
            {busy ? <LoaderCircle size={18} className="wh-route-spinner" /> : <ShieldCheck size={18} />}
            Verify & activate host
          </button>
        </form>
      )}
      <button type="button" className={challenge ? "wh-host-secondary" : "wh-host-primary"}
        disabled={busy || cooldown > 0} onClick={sendCode}>
        <Mail size={18} />
        {cooldown > 0 ? `Resend available in ${cooldown}s` : challenge ? "Resend code" : "Send verification code"}
      </button>
    </section>
  );
};

export default HostOtpVerification;
