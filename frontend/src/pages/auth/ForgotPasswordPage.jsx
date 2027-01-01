import { useState } from "react";

import { Link, useLocation } from "react-router";
import { discoveryReturn } from "../../utils/discoveryReturn.js";

import {
  Zap,
  Mail,
  ArrowLeft,
  ArrowRight,
  LoaderCircle,
  CheckCircle2,
} from "lucide-react";

import { AuthInput, AuthError } from "../../components/auth/AuthFields.jsx";

import { forgotPassword, getAuthError } from "../../services/auth.service.js";

import "./ForgotPasswordPage.css";

const ForgotPasswordPage = () => {
  const intent = discoveryReturn(useLocation().state);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  // Handle forgot password form submission
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (loading || success) {
      return;
    }

    setError("");

    const normalizedEmail = email.trim().toLowerCase();

    // Validate email address
    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }

    try {
      setLoading(true);

      // Request password reset email
      await forgotPassword(normalizedEmail);

      setSuccess(true);
    } catch (error) {
      setError(getAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  // Allow user to enter a different email address
  const handleChangeEmail = () => {
    setSuccess(false);
    setEmail("");
    setError("");
  };

  return (
    <main className="wh-forgot-page">
      <div className="wh-forgot-container">
        {/* WattHood branding */}
        <div className="wh-forgot-brand">
          <Zap size={30} fill="currentColor" />

          <span>WattHood</span>
        </div>

        <div className="wh-forgot-card">
          {!success ? (
            <>
              <div className="wh-forgot-icon">
                <Mail size={30} />
              </div>

              <h1>Forgot password?</h1>

              <p className="wh-forgot-description">
                Enter your registered email address and we'll send you a link to
                reset your password.
              </p>

              <form className="wh-forgot-form" onSubmit={handleSubmit}>
                <AuthInput
                  label="Email address"
                  name="email"
                  type="email"
                  icon={Mail}
                  placeholder="Enter your email address"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={254}
                  disabled={loading}
                  required
                />

                <AuthError message={error} />

                <button
                  type="submit"
                  className="wh-forgot-submit"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <LoaderCircle size={19} className="wh-spin" />
                      Sending reset link...
                    </>
                  ) : (
                    <>
                      Send reset link
                      <ArrowRight size={19} />
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <div className="wh-forgot-success" role="status">
              <div className="wh-forgot-icon">
                <CheckCircle2 size={34} />
              </div>

              <h1>Check your email</h1>

              <p className="wh-forgot-description">
                If an eligible account exists for this email, password reset
                instructions will be sent.
              </p>

              <div className="wh-forgot-email">
                <Mail size={18} />

                <span>{email.trim().toLowerCase()}</span>
              </div>

              <p className="wh-forgot-note">
                The reset link expires in 15 minutes. Remember to check your
                spam folder.
              </p>

              <button
                type="button"
                className="wh-forgot-secondary"
                onClick={handleChangeEmail}
              >
                Use a different email address
              </button>
            </div>
          )}

          <Link state={intent} to="/login" className="wh-forgot-back">
            <ArrowLeft size={17} />
            Back to sign in
          </Link>
        </div>

        <p className="wh-forgot-tagline">Power Together. Drive Further.</p>
      </div>
    </main>
  );
};

export default ForgotPasswordPage;
