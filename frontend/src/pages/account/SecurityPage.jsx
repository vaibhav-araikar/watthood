import { useState } from "react";

import {
  ShieldCheck,
  LockKeyhole,
  Info,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

import PasswordField from "../../components/account/PasswordField.jsx";

import {
  MIN_PASSWORD_LENGTH,
  getPasswordBytes,
  getPasswordStrength,
  validatePasswordChange,
} from "../../utils/changePassword.js";

import "./SecurityPage.css";

const initialValues = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

// Manage account security settings
const SecurityPage = () => {
  const [values, setValues] = useState(initialValues);

  const [message, setMessage] = useState("");

  const errors = validatePasswordChange(values);

  const strength = getPasswordStrength(
    values.newPassword,
  );

  const hasChanges = Object.values(values).some(
    (value) => value.length > 0,
  );

  const isValid = Object.keys(errors).length === 0;

  // Update individual password fields
  const handleChange = (field, value) => {
    setValues((previous) => ({
      ...previous,
      [field]: value,
    }));

    setMessage("");
  };

  // Clear password form
  const handleCancel = () => {
    setValues(initialValues);
    setMessage("");
  };

  // Validate form before API integration
  const handleSubmit = (event) => {
    event.preventDefault();

    if (!isValid) {
      return;
    }

    setMessage(
      "Form validation passed. Password update API integration is pending.",
    );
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

          <p>
            Update your password to keep your account secure.
          </p>
        </div>
      </div>

      <form
        className="wh-security-form"
        onSubmit={handleSubmit}
      >
        <PasswordField
          id="current-password"
          label="Current password"
          value={values.currentPassword}
          onChange={(value) =>
            handleChange("currentPassword", value)
          }
          autoComplete="current-password"
          error={
            values.currentPassword
              ? errors.currentPassword
              : ""
          }
        />

        <PasswordField
          id="new-password"
          label="New password"
          value={values.newPassword}
          onChange={(value) =>
            handleChange("newPassword", value)
          }
          autoComplete="new-password"
          error={
            values.newPassword
              ? errors.newPassword
              : ""
          }
        />

        {/* Live password length indicator */}
        {values.newPassword && (
          <div
            className="wh-password-strength"
            aria-live="polite"
          >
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
              values.newPassword.length >= MIN_PASSWORD_LENGTH
                ? "is-valid"
                : ""
            }
          >
            <CheckCircle2 size={15} />

            At least {MIN_PASSWORD_LENGTH} characters
          </span>

          <span
            className={
              values.newPassword &&
              getPasswordBytes(values.newPassword) <= 72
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
          onChange={(value) =>
            handleChange("confirmPassword", value)
          }
          autoComplete="new-password"
          error={
            values.confirmPassword
              ? errors.confirmPassword
              : ""
          }
        />

        {/* Display session revocation information */}
        <div className="wh-security-notice">
          <Info size={20} />

          <div>
            <strong>Important security information</strong>

            <p>
              Changing your password will sign you out of
              all active sessions, including this device.
              You will need to sign in again using your
              new password.
            </p>
          </div>
        </div>

        {message && (
          <div
            className="wh-security-feedback"
            role="status"
          >
            <AlertCircle size={18} />

            <span>{message}</span>
          </div>
        )}

        {/* Password form actions */}
        <div className="wh-security-actions">
          <button
            type="button"
            className="wh-security-cancel"
            onClick={handleCancel}
            disabled={!hasChanges}
          >
            Cancel
          </button>

          <button
            type="submit"
            className="wh-security-save"
            disabled={!isValid}
          >
            <ShieldCheck size={18} />

            Update password
          </button>
        </div>
      </form>
    </div>
  );
};

export default SecurityPage;
