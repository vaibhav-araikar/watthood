import { useState } from "react";
import { useOutletContext } from "react-router";

import ProfilePhotoEditor from "../../components/account/ProfilePhotoEditor.jsx";

import {
  ShieldCheck,
  LockKeyhole,
  LoaderCircle,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import { getProfileError } from "../../services/profile.service.js";

import ProfileAvatar from "../../components/account/ProfileAvatar.jsx";

import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";

import "./ProfilePage.css";

const roleLabels = {
  driver: "Driver account",
  pending_host: "Host approval pending",
  verified_host: "Verified host",
};

// Display authenticated account information
const ProfilePage = () => {
  const { user, isVerified, updateProfile } = useAuth();

  const { photo } = useOutletContext();

  // Maintain editable profile information
  const [draftName, setDraftName] = useState(null);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");

  const [success, setSuccess] = useState("");

  const name = draftName ?? user.name ?? "";

  const trimmedName = name.trim();

  const hasChanges = trimmedName !== (user.name || "");

  // Protect unsaved profile changes
  useUnsavedChanges(hasChanges);

  const isValidName = trimmedName.length >= 2 && trimmedName.length <= 80;

  // Handle name input changes
  const handleNameChange = (event) => {
    setDraftName(event.target.value);

    setError("");
    setSuccess("");
  };

  // Restore original profile information
  const handleCancel = () => {
    setDraftName(null);

    setError("");
    setSuccess("");
  };

  // Save updated personal information
  const handleSave = async (event) => {
    event.preventDefault();

    if (saving || !hasChanges) {
      return;
    }

    setError("");
    setSuccess("");

    // Validate name before sending the request
    if (!isValidName) {
      setError("Name must contain between 2 and 80 characters");

      return;
    }

    setSaving(true);

    try {
      await updateProfile({
        name: trimmedName,
      });

      // Use the updated name from authentication state
      setDraftName(null);

      setSuccess("Profile updated successfully.");
    } catch (error) {
      setError(await getProfileError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="wh-profile-card">
      <div className="wh-profile-heading">
        <h2>Personal information</h2>

        <p>Manage your profile and personal details.</p>
      </div>

      <div className="wh-profile-identity">
        <ProfileAvatar
          name={user.name}
          imageUrl={photo.imageUrl}
          size="large"
        />

        <div className="wh-profile-identity-info">
          <h3>{user.name}</h3>

          <p>{roleLabels[user.role] || "WattHood account"}</p>

          {isVerified && (
            <div className="wh-profile-verified">
              <ShieldCheck size={16} />
              Email verified
            </div>
          )}
        </div>
      </div>

      {/* Profile picture upload, preview and removal */}
      <ProfilePhotoEditor photo={photo} />

      <div className="wh-profile-divider" />

      <form
        className="wh-profile-form"
        onSubmit={handleSave}
        noValidate
        aria-busy={saving}
      >
        <div className="wh-profile-fields">
          <div className="wh-profile-field">
            <label htmlFor="profile-name">Full name</label>

            <input
              id="profile-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={handleNameChange}
              maxLength={80}
              disabled={saving}
              aria-describedby="profile-name-help"
              aria-invalid={!isValidName}
              required
            />

            <div className="wh-profile-field-footer">
              <small id="profile-name-help">Enter your full name.</small>

              <small>{trimmedName.length}/80</small>
            </div>
          </div>

          <div className="wh-profile-field">
            <label htmlFor="profile-email">Email address</label>

            <div className="wh-profile-input-wrapper">
              <input
                id="profile-email"
                type="email"
                value={user.email || ""}
                readOnly
              />

              <ShieldCheck
                size={18}
                className="wh-profile-email-icon"
                aria-hidden="true"
              />
            </div>

            <small>Your email address is verified.</small>
          </div>

          <div className="wh-profile-field">
            <label htmlFor="profile-phone">Mobile number</label>

            <div className="wh-profile-input-wrapper">
              <input
                id="profile-phone"
                type="tel"
                value={user.phone || ""}
                readOnly
              />

              <LockKeyhole size={17} aria-hidden="true" />
            </div>

            <small>Your mobile number is used for contact and login.</small>
          </div>
        </div>

        {error && (
          <div
            className="wh-profile-message wh-profile-message--error"
            role="alert"
          >
            <AlertCircle size={18} />

            <span>{error}</span>
          </div>
        )}

        {success && (
          <div
            className="wh-profile-message wh-profile-message--success"
            role="status"
          >
            <CheckCircle2 size={18} />

            <span>{success}</span>
          </div>
        )}

        <div className="wh-profile-divider" />

        <div className="wh-profile-actions">
          <div className="wh-profile-change-status" aria-live="polite">
            {hasChanges && "You have unsaved changes."}
          </div>

          <div className="wh-profile-action-buttons">
            <button
              type="button"
              className="wh-profile-cancel"
              onClick={handleCancel}
              disabled={!hasChanges || saving}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="wh-profile-save"
              disabled={!hasChanges || !isValidName || saving}
            >
              {saving && (
                <LoaderCircle size={17} className="wh-route-spinner" />
              )}

              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};

export default ProfilePage;
