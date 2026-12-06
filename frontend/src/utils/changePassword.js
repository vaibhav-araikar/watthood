// Match development and production password requirements
export const MIN_PASSWORD_LENGTH =
  import.meta.env.DEV ? 8 : 15;

export const MAX_PASSWORD_BYTES = 72;

// Calculate actual UTF-8 password size
export const getPasswordBytes = (password) => {
  return new TextEncoder().encode(password).length;
};

// Validate change password form
export const validatePasswordChange = (values) => {
  const errors = {};

  const {
    currentPassword,
    newPassword,
    confirmPassword,
  } = values;

  if (!currentPassword) {
    errors.currentPassword = "Current password is required";
  } else if (
    getPasswordBytes(currentPassword) > MAX_PASSWORD_BYTES
  ) {
    errors.currentPassword =
      "Password must not exceed 72 bytes";
  }

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    errors.newPassword =
      `Password must contain at least ${MIN_PASSWORD_LENGTH} characters`;
  } else if (
    getPasswordBytes(newPassword) > MAX_PASSWORD_BYTES
  ) {
    errors.newPassword =
      "Password must not exceed 72 bytes";
  } else if (currentPassword === newPassword) {
    errors.newPassword =
      "New password must be different from current password";
  }

  if (!confirmPassword) {
    errors.confirmPassword =
      "Please confirm your new password";
  } else if (
    getPasswordBytes(confirmPassword) > MAX_PASSWORD_BYTES
  ) {
    errors.confirmPassword =
      "Password must not exceed 72 bytes";
  } else if (newPassword !== confirmPassword) {
    errors.confirmPassword = "Passwords do not match";
  }

  return errors;
};

// Provide a simple length-based password indicator
export const getPasswordStrength = (password) => {
  if (!password) {
    return { score: 0, label: "" };
  }

  if (getPasswordBytes(password) > MAX_PASSWORD_BYTES) {
    return { score: 0, label: "Password is too long" };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return { score: 1, label: "Too short" };
  }

  if (password.length < 15) {
    return { score: 2, label: "Minimum length met" };
  }

  if (password.length < 20) {
    return { score: 3, label: "Good length" };
  }

  return { score: 4, label: "Excellent length" };
};
