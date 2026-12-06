import { useState } from "react";

import {
  LockKeyhole,
  Eye,
  EyeOff,
} from "lucide-react";

// Reusable password input with visibility control
const PasswordField = ({
  id,
  label,
  value,
  onChange,
  autoComplete,
  disabled = false,
  error = "",
}) => {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="wh-security-field">
      <label htmlFor={id}>{label}</label>

      <div
        className={`wh-security-input ${
          error ? "has-error" : ""
        }`}
      >
        <LockKeyhole size={18} />

        <input
          id={id}
          type={showPassword ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={`Enter ${label.toLowerCase()}`}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          required
        />

        <button
          type="button"
          onClick={() => setShowPassword(!showPassword)}
          disabled={disabled}
          aria-label={
            showPassword ? `Hide ${label}` : `Show ${label}`
          }
          aria-pressed={showPassword}
        >
          {showPassword ? (
            <EyeOff size={19} />
          ) : (
            <Eye size={19} />
          )}
        </button>
      </div>

      {error && (
        <span
          id={`${id}-error`}
          className="wh-security-field-error"
        >
          {error}
        </span>
      )}
    </div>
  );
};

export default PasswordField;
