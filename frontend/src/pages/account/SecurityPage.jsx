import { useRef, useState } from "react";

import {
  ShieldCheck,
  LockKeyhole,
  Info,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import { getAuthError } from "../../services/auth.service.js";

import PasswordField from "../../components/account/PasswordField.jsx";

import {
  MIN_PASSWORD_LENGTH,
  getPasswordBytes,
  getPasswordStrength,
  validatePasswordChange,
} from "../../utils/changePassword.js";

import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";

import EmailChangePanel from "../../components/account/EmailChangePanel.jsx";

import "./SecurityPage.css";

const initialValues = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

// Manage account security settings
const SecurityPage = () => {
  const { changePassword } = useAuth();

  const submitting = useRef(false);

  const [values, setValues] = useState(initialValues);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");

  const errors = validatePasswordChange(values);
  const isValid = Object.keys(errors).length === 0;

  const strength = getPasswordStrength(values.newPassword);
  const hasChanges = Object.values(values).some((value) => value.length > 0);

  // Protect unsaved password changes
  useUnsavedChanges(hasChanges);

  // Update individual password fields
  const handleChange = (field, value) => {
    setValues((previous) => ({
      ...previous,
      [field]: value,
    }));

    setError("");
  };

  // Clear password form
  const handleCancel = () => {
    if (submitting.current) {
      return;
    }

    setValues(initialValues);
    setError("");
  };

  // Validate form and submit password change request
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!isValid || submitting.current) {
      return;
    }

    // Prevent duplicate password change requests
    submitting.current = true;

    setSaving(true);
    setError("");

    try {
      // Change password using authenticated API request
      await changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
      });

      // Remove passwords from form after successful update
      setValues(initialValues);

      // ProtectedRoute redirects to login after session clearing
    } catch (error) {
      if (!error.response && error.request) {
        setError(
          "Unable to confirm the password change. Please check your connection and sign in again before retrying.",
        );
      } else {
        setError(getAuthError(error));
      }
    } finally {
      submitting.current = false;

      setSaving(false);
    }
  };

  return (
    <div className="wh-security-page">
      <div className="wh-security-header">
        <div className="wh-security-header-icon">
          <ShieldCheck size={28} />
        </div>

        <div>
          <h2>Security</h2>

          <p>Keep your WattHood account protected.</p>
        </div>
      </div>

      <div className="wh-security-divider" />

      <div className="wh-security-section-heading">
        <LockKeyhole size={21} />

        <div>
          <h3>Change password</h3>

          <p>Update your password to keep your account secure.</p>
        </div>
      </div>

      <form
        className="wh-security-form"
        onSubmit={handleSubmit}
        aria-busy={saving}
      >
        <PasswordField
          id="current-password"
          label="Current password"
          value={values.currentPassword}
          onChange={(value) => handleChange("currentPassword", value)}
          autoComplete="current-password"
          disabled={saving}
          error={values.currentPassword ? errors.currentPassword : ""}
        />

        <PasswordField
          id="new-password"
          label="New password"
          value={values.newPassword}
          onChange={(value) => handleChange("newPassword", value)}
          autoComplete="new-password"
          disabled={saving}
          error={values.newPassword ? errors.newPassword : ""}
        />

        {/* Live password length indicator */}
        {values.newPassword && (
          <div className="wh-password-strength" aria-live="polite">
            <div className="wh-password-strength-bars">
              {[1, 2, 3, 4].map((level) => (
                <span
                  key={level}
                  className={
                    level <= strength.score
                      ? `is-active level-${strength.score}`
                      : ""
                  }
                />
              ))}
            </div>

            <span>{strength.label}</span>
          </div>
        )}

        {/* Password requirements */}
        <div className="wh-password-requirements">
          <span
            className={
              values.newPassword.length >= MIN_PASSWORD_LENGTH ? "is-valid" : ""
            }
          >
            <CheckCircle2 size={15} />
            At least {MIN_PASSWORD_LENGTH} characters
          </span>

          <span
            className={
              values.newPassword && getPasswordBytes(values.newPassword) <= 72
                ? "is-valid"
                : ""
            }
          >
            <CheckCircle2 size={15} />
            Maximum 72 UTF-8 bytes
          </span>

          <span
            className={
              values.newPassword &&
              values.currentPassword &&
              values.newPassword !== values.currentPassword
                ? "is-valid"
                : ""
            }
          >
            <CheckCircle2 size={15} />
            Different from your current password
          </span>
        </div>

        <PasswordField
          id="confirm-password"
          label="Confirm new password"
          value={values.confirmPassword}
          onChange={(value) => handleChange("confirmPassword", value)}
          autoComplete="new-password"
          disabled={saving}
          error={values.confirmPassword ? errors.confirmPassword : ""}
        />

        {/* Display session revocation information */}
        <div className="wh-security-notice">
          <Info size={20} />

          <div>
            <strong>Important security information</strong>

            <p>
              Changing your password will sign you out of all active sessions,
              including this device. You will need to sign in again using your
              new password.
            </p>
          </div>
        </div>

        {/* Display password change errors */}
        {error && (
          <div
            className="wh-security-feedback wh-security-feedback--error"
            role="alert"
          >
            <AlertCircle size={18} />

            <span>{error}</span>
          </div>
        )}

        {/* Password form actions */}
        <div className="wh-security-actions">
          <button
            type="button"
            className="wh-security-cancel"
            onClick={handleCancel}
            disabled={!hasChanges || saving}
          >
            Cancel
          </button>

          <button
            type="submit"
            className="wh-security-save"
            disabled={!isValid || saving}
          >
            {saving ? (
              <LoaderCircle size={18} className="wh-route-spinner" />
            ) : (
              <ShieldCheck size={18} />
            )}

            {saving ? "Updating password..." : "Update password"}
          </button>
        </div>
      </form>

      <div className="wh-security-divider" />
      <EmailChangePanel />
    </div>
  );
};

export default SecurityPage;
