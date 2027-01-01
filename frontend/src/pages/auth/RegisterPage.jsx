import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router";
import {
  UserRound,
  Mail,
  LockKeyhole,
  ArrowRight,
  LoaderCircle,
  CheckCircle2,
} from "lucide-react";
import { afterSignIn, discoveryReturn } from "../../utils/discoveryReturn.js";
import useAuth from "../../hooks/useAuth.js";
import { registerUser, getAuthError } from "../../services/auth.service.js";
import {
  AuthInput,
  PhoneField,
  AuthError,
  AuthLoading,
} from "../../components/auth/AuthFields.jsx";
import { normalizePhone } from "../../utils/phone.js";
import {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
  getPasswordBytes,
} from "../../utils/changePassword.js";
import "./RegisterPage.css";

const RegisterPage = () => {
  const intent = discoveryReturn(useLocation().state);
  const { isLoading, isAuthenticated, isVerified } = useAuth();
  const [country, setCountry] = useState("IN");
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRegistered, setIsRegistered] = useState(false);

  // Update registration form
  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormData((previous) => ({ ...previous, [name]: value }));
    setError("");
  };

  // Calculate password requirements
  const passwordBytes = getPasswordBytes(formData.password);
  const hasMinimumLength = formData.password.length >= MIN_PASSWORD_LENGTH;
  const hasValidByteLength = passwordBytes <= MAX_PASSWORD_BYTES;
  const passwordsMatch =
    formData.password !== "" && formData.password === formData.confirmPassword;

  // Validate registration form
  const validateForm = (phone) => {
    const name = formData.name.trim();
    const email = formData.email.trim();
    if (name.length < 2 || name.length > 80)
      return "Full name must contain 2 to 80 characters";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return "Please enter a valid email address";
    if (!phone) return "Enter a valid mobile number for the selected country";
    if (!hasMinimumLength)
      return `Password must contain at least ${MIN_PASSWORD_LENGTH} characters`;
    if (!hasValidByteLength) return `Password must not exceed ${MAX_PASSWORD_BYTES} bytes`;
    if (!passwordsMatch) return "Passwords do not match";
    return "";
  };

  // Handle registration form submission
  const handleRegister = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError("");
    const phone = normalizePhone(formData.phone, country);
    const validationError = validateForm(phone);
    if (validationError) {
      setError(validationError);
      return;
    }
    setIsSubmitting(true);
    try {
      // Send only fields accepted by backend
      await registerUser({
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        phone,
        password: formData.password,
      });
      setIsRegistered(true);
    } catch (error) {
      setError(getAuthError(error));
    } finally {
      // Remove password information from form
      setFormData((previous) => ({
        ...previous,
        password: "",
        confirmPassword: "",
      }));
      setIsSubmitting(false);
    }
  };

  // Wait for existing session restoration
  if (isLoading) return <AuthLoading />;

  // Redirect authenticated users
  if (isAuthenticated)
    return <Navigate {...afterSignIn(isVerified, intent)} replace />;

  // Display successful registration
  if (isRegistered)
    return (
      <div className="wh-auth-success">
        <CheckCircle2 size={56} />
        <h2>Account created!</h2>
        <p>{intent ? "Sign in and verify your email to find nearby chargers." : "Sign in to verify your email address."}</p>
        <Link data-auth-switch state={intent} to="/login" className="wh-auth-button">
          Continue to sign in <ArrowRight size={18} />
        </Link>
      </div>
    );

  return (
    <div className="wh-register-page">
      {/* Registration heading */}
      <div className="wh-auth-heading">
        <h2>Create your account</h2>
        <p>{intent ? "Create an account to find nearby chargers." : "Start your journey with WattHood."}</p>
      </div>

      {/* Registration error message */}
      <AuthError message={error} />

      {/* Registration form */}
      <form className="wh-auth-form" onSubmit={handleRegister} noValidate>
        {/* Full name */}
        <AuthInput
          label="Full name"
          name="name"
          icon={UserRound}
          placeholder="Enter your full name"
          autoComplete="name"
          value={formData.name}
          onChange={handleChange}
          maxLength={80}
          disabled={isSubmitting}
          required
        />

        {/* Email address */}
        <AuthInput
          label="Email address"
          name="email"
          type="email"
          icon={Mail}
          placeholder="Enter your email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={formData.email}
          onChange={handleChange}
          maxLength={254}
          disabled={isSubmitting}
          required
        />

        {/* Mobile number */}
        <PhoneField
          country={country}
          setCountry={setCountry}
          value={formData.phone}
          onChange={handleChange}
          disabled={isSubmitting}
        />

        {/* Password */}
        <AuthInput
          label="Password"
          name="password"
          type="password"
          icon={LockKeyhole}
          placeholder="Create a password"
          autoComplete="new-password"
          value={formData.password}
          onChange={handleChange}
          disabled={isSubmitting}
          required
        />

        {/* Password requirements */}
        <div className="wh-password-rules" aria-live="polite">
          <span className={hasMinimumLength ? "wh-good" : ""}>
            <CheckCircle2 size={13} /> At least {MIN_PASSWORD_LENGTH} characters
          </span>
          <span
            className={
              !hasValidByteLength
                ? "wh-bad"
                : formData.password
                  ? "wh-good"
                  : ""
            }
          >
            <CheckCircle2 size={13} /> Maximum {MAX_PASSWORD_BYTES} bytes
          </span>
        </div>

        {/* Confirm password */}
        <AuthInput
          label="Confirm password"
          name="confirmPassword"
          type="password"
          icon={LockKeyhole}
          placeholder="Confirm your password"
          autoComplete="new-password"
          value={formData.confirmPassword}
          onChange={handleChange}
          disabled={isSubmitting}
          required
        />

        {formData.confirmPassword && (
          <div
            className={`wh-match ${passwordsMatch ? "wh-match-good" : "wh-match-bad"}`}
          >
            {passwordsMatch ? "Passwords match" : "Passwords do not match"}
          </div>
        )}

        {/* Registration button */}
        <button
          className="wh-auth-button"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <LoaderCircle size={18} className="wh-spin" />
              Creating account...
            </>
          ) : (
            <>
              Create account <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      {/* Login link */}
      <p className="wh-auth-switch">
        Already have an account?{" "}
        <Link data-auth-switch state={intent} to="/login" className="wh-auth-link">
          Sign in
        </Link>
      </p>
    </div>
  );
};

export default RegisterPage;
