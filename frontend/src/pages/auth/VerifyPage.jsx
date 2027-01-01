import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { ShieldCheck, Mail, ArrowRight, LoaderCircle } from "lucide-react";

import { afterSignIn, discoveryReturn } from "../../utils/discoveryReturn.js";
import useAuth from "../../hooks/useAuth.js";
import { getAccessToken } from "../../utils/authStore.js";
import { requestOtp, verifyOtp } from "../../services/otp.service.js";
import { getAuthError } from "../../services/auth.service.js";
import { AuthError, AuthLoading } from "../../components/auth/AuthFields.jsx";

import "./VerifyPage.css";

const formatTime = (seconds) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

const secondsLeft = (deadline, now) =>
  Math.max(0, Math.ceil((deadline - now) / 1000));

// Keep the email challenge separate and never store OTPs in browser storage.
const VerificationForm = ({ user, restoreSession, logout }) => {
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

  const cooldown = secondsLeft(resendAt, now);

  const expiresIn = challenge ? secondsLeft(challenge.expiresAt, now) : 0;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (challenge && !busy && !needsRefresh) {
      inputRef.current?.focus();
    }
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

        setError(
          "Your access token expired or the session was revoked. Refresh your session before continuing.",
        );
      } else {
        setError(getAuthError(err));
      }

      // Respect server cooldown even after the page has been reloaded.
      if (name === "send" && [429, 502].includes(err.response?.status)) {
        const retryAfter = Number(
          err.response.headers?.["retry-after"] ??
            err.response.data?.retryAfter,
        );

        const seconds =
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;

        setResendAt(Date.now() + seconds * 1000);

        setNow(Date.now());
      }
    } finally {
      inFlight.current = false;

      setBusy("");
    }
  };

  // Refresh the access token after verification so its scope matches the account.
  const refreshVerificationState = async () => {
    const refreshedUser = await restoreSession();

    if (!refreshedUser) {
      throw new Error(
        "Session could not be restored. Please retry or sign in again.",
      );
    }

    setNeedsRefresh(false);

    setNotice("Account status refreshed.");
  };

  // Request email verification code
  const handleSend = () =>
    runAction("send", async () => {
      const response = await requestOtp("email", getAccessToken());

      // Refresh session if email is already verified
      if (response.message === "Already verified") {
        setChallenge(null);

        setOtp("");

        setNeedsRefresh(true);

        await refreshVerificationState();

        return;
      }

      const data = response.data ?? response;

      const expiry = Date.parse(data.expiresAt);

      if (!data.challengeId || !Number.isFinite(expiry)) {
        throw new Error("Invalid verification challenge response");
      }

      const sentAt = Date.now();

      setChallenge({
        id: data.challengeId,
        expiresAt: expiry,
      });

      setOtp("");

      setResendAt(sentAt + 60_000);

      setNow(sentAt);

      setNotice(
        response.message === "Development OTP generated"
          ? "Development verification code generated. Check the backend terminal."
          : "Verification code sent. Please check your email inbox and spam folder.",
      );
    });

  // Verify the submitted email OTP
  const handleVerify = (event) => {
    event.preventDefault();

    if (!challenge || expiresIn === 0 || !/^\d{6}$/.test(otp)) {
      return;
    }

    void runAction("verify", async () => {
      try {
        await verifyOtp("email", challenge.id, otp, getAccessToken());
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
      <div className="wh-verify-symbol">
        <ShieldCheck size={26} aria-hidden="true" />
      </div>

      <div className="wh-auth-heading">
        <h2>Verify your email</h2>

        <p>Verify your email address to unlock your WattHood account.</p>
      </div>

      {/* Email verification status */}
      <div className="wh-verify-step wh-current-step">
        <Mail size={19} aria-hidden="true" />

        <span>Email address</span>

        <span className="wh-step-status">Verification required</span>
      </div>

      <AuthError message={error} />

      {notice && (
        <p className="wh-verify-notice" role="status">
          {notice}
        </p>
      )}

      <div className="wh-verify-destination">
        <h3>Confirm your email address</h3>

        <p>
          {challenge ? "Code requested for " : "Request a code for "}
          <strong>{user.email}</strong>.
        </p>
      </div>

      {needsRefresh ? (
        <button
          type="button"
          className="wh-auth-button wh-verify-wide"
          disabled={Boolean(busy)}
          onClick={() => runAction("refresh", refreshVerificationState)}
        >
          {busy ? "Refreshing..." : "Refresh session"}
        </button>
      ) : (
        <>
          {challenge && (
            <form className="wh-auth-form" onSubmit={handleVerify}>
              {/* One accessible input supports pasting all six digits */}
              <div className="wh-field wh-otp-field">
                <label htmlFor="verification-code">
                  6-digit verification code
                </label>

                <input
                  ref={inputRef}
                  id="verification-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  placeholder="000000"
                  onChange={(event) =>
                    setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  disabled={Boolean(busy) || expiresIn === 0}
                  required
                />
              </div>

              <p className="wh-verify-timer">
                {expiresIn > 0
                  ? `Code expires in ${formatTime(expiresIn)}`
                  : "Code expired. Request another code."}
              </p>

              <button
                type="submit"
                className="wh-auth-button"
                disabled={Boolean(busy) || otp.length !== 6 || expiresIn === 0}
              >
                {busy === "verify" ? (
                  <>
                    <LoaderCircle size={18} className="wh-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    Verify email
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
          )}

          <button
            type="button"
            className={
              challenge
                ? "wh-verify-secondary"
                : "wh-auth-button wh-verify-wide"
            }
            disabled={Boolean(busy) || cooldown > 0}
            onClick={handleSend}
          >
            {busy === "send"
              ? "Requesting code..."
              : cooldown > 0
                ? `Resend in ${formatTime(cooldown)}`
                : challenge
                  ? "Resend code"
                  : "Send verification code"}
          </button>
        </>
      )}

      <div className="wh-verify-security">
        <ShieldCheck size={15} aria-hidden="true" />

        <span>Your verification code is valid for 5 minutes.</span>
      </div>

      <p className="wh-auth-switch">
        Wrong account?{" "}
        <button
          className="wh-verify-link"
          type="button"
          disabled={Boolean(busy)}
          onClick={() => runAction("logout", logout)}
        >
          Sign out
        </button>
      </p>
    </div>
  );
};

const VerifyPage = () => {
  const intent = discoveryReturn(useLocation().state);
  const {
    user,
    status,
    isLoading,
    isAuthenticated,
    isVerified,
    error,
    restoreSession,
    logout,
  } = useAuth();

  const [retrying, setRetrying] = useState(false);

  if (isLoading) return <AuthLoading />;

  if (status === "error") {
    return (
      <div className="wh-verify-page">
        <div className="wh-auth-heading">
          <h2>Session unavailable</h2>

          <p>Reconnect to continue verification.</p>
        </div>

        <AuthError message={error} />

        <button
          className="wh-auth-button wh-verify-wide"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);

            try {
              await restoreSession();
            } finally {
              setRetrying(false);
            }
          }}
        >
          {retrying ? "Retrying..." : "Retry session"}
        </button>

        <p className="wh-auth-switch">
          <Link className="wh-auth-link" state={intent} to="/login">
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={intent} replace />;
  }

  if (isVerified) {
    return <Navigate {...afterSignIn(isVerified, intent)} replace />;
  }

  return (
    <VerificationForm
      key={user.id}
      user={user}
      restoreSession={restoreSession}
      logout={logout}
    />
  );
};

export default VerifyPage;
