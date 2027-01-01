import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { Mail, LockKeyhole, ArrowRight, LoaderCircle } from "lucide-react";
import { afterSignIn, discoveryReturn } from "../../utils/discoveryReturn.js";
import useAuth from "../../hooks/useAuth.js";
import { getAuthError } from "../../services/auth.service.js";
import {
  AuthInput,
  PhoneField,
  AuthError,
  AuthLoading,
} from "../../components/auth/AuthFields.jsx";
import { normalizePhone } from "../../utils/phone.js";
import AuthSuccessNotice from "../../components/auth/AuthSuccessNotice.jsx";
import "./LoginPage.css";

const LoginPage = () => {
  const intent = discoveryReturn(useLocation().state);
  const {
    login,
    isAuthenticated,
    isVerified,
    isLoading,

    error: sessionError,
    notice,
  } = useAuth();

  const [mode, setMode] = useState("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("IN");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Keep each identifier, but never carry a password to a different method.
  const changeMode = (next) => {
    if (next !== mode) {
      setPassword("");
      setMode(next);
    }
    setError("");
  };

  // Validate login form
  const validateForm = (identifier) => {
    if (
      !identifier ||
      (mode === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier))
    )
      return mode === "email"
        ? "Enter a valid email address"
        : "Enter a valid number for the selected country";

    if (!password) return "Please enter your password";

    if (new TextEncoder().encode(password).length > 72)
      return "Password must not exceed 72 bytes";

    return "";
  };

  // Handle login form submission
  const handleLogin = async (event) => {
    event.preventDefault();

    if (isSubmitting) return;

    setError("");

    const identifier =
      mode === "email" ? email.trim() : normalizePhone(phone, country);

    const validationError = validateForm(identifier);

    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSubmitting(true);

    try {
      await login({ identifier, password });
    } catch (error) {
      setError(getAuthError(error));
    } finally {
      setPassword("");
      setIsSubmitting(false);
    }
  };

  // Wait for existing session restoration
  if (isLoading) return <AuthLoading />;

  // Redirect authenticated users
  if (isAuthenticated)
    return <Navigate {...afterSignIn(isVerified, intent)} replace />;

  return (
    <div className="wh-login-page">
      {/* Login heading */}
      <div className="wh-auth-heading">
        <h2>Welcome back</h2>
        <p>{intent ? "Sign in to find nearby chargers." : "Sign in to your WattHood account."}</p>
      </div>

      {/* Display successful authentication operations */}
      <AuthSuccessNotice message={notice} />

      {/* Login error message */}
      <AuthError message={error || sessionError} />

      <div className="wh-mode" aria-label="Sign-in method">
        <button
          type="button"
          aria-pressed={mode === "email"}
          disabled={isSubmitting}
          onClick={() => changeMode("email")}
        >
          Email
        </button>

        <button
          type="button"
          aria-pressed={mode === "mobile"}
          disabled={isSubmitting}
          onClick={() => changeMode("mobile")}
        >
          Mobile number
        </button>
      </div>

      {/* Login form */}
      <form className="wh-auth-form" onSubmit={handleLogin} noValidate>
        {/* Email or mobile number */}
        {mode === "email" ? (
          <AuthInput
            label="Email address"
            name="email"
            type="email"
            icon={Mail}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            disabled={isSubmitting}
            required
          />
        ) : (
          <PhoneField
            country={country}
            setCountry={setCountry}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={isSubmitting}
          />
        )}

        {/* Password input */}
        {/* Show or hide password */}
        <AuthInput
          key={mode}
          label="Password"
          name="password"
          type="password"
          icon={LockKeyhole}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password"
          autoComplete="current-password"
          disabled={isSubmitting}
          required
        />

        {/* Forgot password link */}
        <div className="wh-auth-forgot">
          <Link state={intent} to="/forgot-password" className="wh-auth-link">
            Forgot password?
          </Link>
        </div>

        {/* Login button */}
        <button
          className="wh-auth-button"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <LoaderCircle size={18} className="wh-spin" />
              Signing in...
            </>
          ) : (
            <>
              Sign in <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      {/* Registration link */}
      <p className="wh-auth-switch">
        New to WattHood?{" "}
        <Link data-auth-switch state={intent} to="/register" className="wh-auth-link">
          Create account
        </Link>
      </p>
    </div>
  );
};

export default LoginPage;
