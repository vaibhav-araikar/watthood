import { useEffect, useState } from "react";

import { Link, useLocation, useNavigate } from "react-router";

import {
  Zap,
  LockKeyhole,
  ArrowLeft,
  ArrowRight,
  LoaderCircle,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";

import { AuthInput, AuthError } from "../../components/auth/AuthFields.jsx";

import { resetPassword, getAuthError } from "../../services/auth.service.js";

import {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
  getPasswordBytes,
} from "../../utils/changePassword.js";
import "./ForgotPasswordPage.css";
import "./ResetPasswordPage.css";

const ResetPasswordPage = () => {
  const location = useLocation();

  const navigate = useNavigate();

  // Extract reset token from the URL fragment
  const [token, setToken] = useState(() => {
    const params = new URLSearchParams(location.hash.substring(1));

    return params.get("token") || "";
  });

  const [newPassword, setNewPassword] = useState("");

  const [confirmPassword, setConfirmPassword] = useState("");

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const [success, setSuccess] = useState(false);

  // Validate reset token format
  const isValidToken = /^[a-f0-9]{64}$/.test(token);

  // Calculate password size in UTF-8 bytes
  const passwordBytes = getPasswordBytes(newPassword);

  // Remove sensitive reset token from browser URL
  useEffect(() => {
    if (location.hash) {
      navigate(
        {
          pathname: location.pathname,
          search: location.search,
          hash: "",
        },
        {
          replace: true,
        },
      );
    }
  }, [location.hash, location.pathname, location.search, navigate]);

  // Handle password reset form submission
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (loading || success) {
      return;
    }

    setError("");

    // Validate reset token
    if (!isValidToken) {
      setError("Invalid password reset link.");
      return;
    }

    // Validate minimum password length
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(
        `Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`,
      );

      return;
    }

    // Validate maximum password size
    if (passwordBytes > MAX_PASSWORD_BYTES) {
      setError(`Password must not exceed ${MAX_PASSWORD_BYTES} bytes.`);
      return;
    }

    // Validate password confirmation
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    try {
      setLoading(true);

      // Submit new password to backend
      await resetPassword(token, newPassword, confirmPassword);

      // Clear sensitive information after successful reset
      setToken("");
      setNewPassword("");
      setConfirmPassword("");

      setSuccess(true);
    } catch (error) {
      setError(getAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="wh-forgot-page wh-reset-page">
      <div className="wh-forgot-container">
        {/* WattHood branding */}
        <div className="wh-forgot-brand">
          <Zap size={30} fill="currentColor" />

          <span>WattHood</span>
        </div>

        <div className="wh-forgot-card wh-reset-card">
          {success ? (
            <div className="wh-forgot-success" role="status">
              <div className="wh-forgot-icon">
                <CheckCircle2 size={34} />
              </div>

              <h1>Password updated!</h1>

              <p className="wh-forgot-description">
                Your password has been successfully reset. You can now sign in
                using your new password.
              </p>

              <div className="wh-reset-security">
                <ShieldCheck size={22} />

                <span>
                  For your security, all previous sessions have been signed out.
                </span>
              </div>

              <Link
                to="/login"
                replace
                className="wh-forgot-submit wh-reset-link"
              >
                Sign in now
                <ArrowRight size={19} />
              </Link>
            </div>
          ) : !isValidToken ? (
            <div className="wh-forgot-success">
              <div className="wh-forgot-icon wh-reset-invalid">
                <AlertCircle size={32} />
              </div>

              <h1>Invalid reset link</h1>

              <p className="wh-forgot-description">
                This password reset link is invalid or incomplete. Please
                request a new link.
              </p>

              <Link
                to="/forgot-password"
                replace
                className="wh-forgot-submit wh-reset-link"
              >
                Request new reset link
                <ArrowRight size={19} />
              </Link>

              <Link to="/login" className="wh-forgot-back">
                <ArrowLeft size={17} />
                Back to sign in
              </Link>
            </div>
          ) : (
            <>
              <div className="wh-forgot-icon">
                <LockKeyhole size={30} />
              </div>

              <h1>Reset password</h1>

              <p className="wh-forgot-description">
                Create a new password for your WattHood account.
              </p>

              <form className="wh-forgot-form" onSubmit={handleSubmit}>
                <AuthInput
                  label="New password"
                  name="newPassword"
                  type="password"
                  icon={LockKeyhole}
                  placeholder="Enter new password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  minLength={MIN_PASSWORD_LENGTH}
                  disabled={loading}
                  required
                />

                <AuthInput
                  label="Confirm password"
                  name="confirmPassword"
                  type="password"
                  icon={LockKeyhole}
                  placeholder="Confirm new password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  disabled={loading}
                  required
                />

                {/* Password requirements */}
                <div className="wh-reset-requirements">
                  <p>Password requirements</p>

                  <div
                    className={
                      newPassword.length >= MIN_PASSWORD_LENGTH
                        ? "wh-reset-rule wh-reset-rule-valid"
                        : "wh-reset-rule"
                    }
                  >
                    <CheckCircle2 size={16} />
                    At least {MIN_PASSWORD_LENGTH} characters
                  </div>

                  <div
                    className={
                      newPassword && passwordBytes <= MAX_PASSWORD_BYTES
                        ? "wh-reset-rule wh-reset-rule-valid"
                        : "wh-reset-rule"
                    }
                  >
                    <CheckCircle2 size={16} />
                    Maximum {MAX_PASSWORD_BYTES} UTF-8 bytes
                  </div>

                  <div
                    className={
                      confirmPassword && newPassword === confirmPassword
                        ? "wh-reset-rule wh-reset-rule-valid"
                        : "wh-reset-rule"
                    }
                  >
                    <CheckCircle2 size={16} />
                    Passwords must match
                  </div>
                </div>

                <AuthError message={error} />

                <button
                  type="submit"
                  className="wh-forgot-submit"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <LoaderCircle size={19} className="wh-spin" />
                      Resetting password...
                    </>
                  ) : (
                    <>
                      Reset password
                      <ArrowRight size={19} />
                    </>
                  )}
                </button>
              </form>

              <Link to="/forgot-password" className="wh-reset-request-new">
                Request a new reset link
              </Link>

              <Link to="/login" className="wh-forgot-back">
                <ArrowLeft size={17} />
                Back to sign in
              </Link>
            </>
          )}
        </div>

        <p className="wh-forgot-tagline">Power Together. Drive Further.</p>
      </div>
    </main>
  );
};

export default ResetPasswordPage;
