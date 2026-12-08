import { useState } from "react";

import {
  Settings,
  Moon,
  Accessibility,
  Languages,
  IndianRupee,
  Clock3,
  Ruler,
  MapPin,
  RotateCcw,
  Save,
  LoaderCircle,
  AlertCircle,
  CheckCircle2,
  Info,
} from "lucide-react";

import AccountPreferenceRow from "../../components/account/AccountPreferenceRow.jsx";

import "./PreferencesPage.css";

// Supported reduced motion options
const reducedMotionOptions = [
  {
    value: "system",
    label: "Follow system",
  },

  {
    value: "reduce",
    label: "Reduce motion",
  },
];

// Supported regional time zones
const timeZoneOptions = [
  {
    value: "Asia/Kolkata",
    label: "India (IST)",
  },

  {
    value: "UTC",
    label: "Coordinated Universal Time",
  },
];

// Supported distance display units
const distanceUnitOptions = [
  {
    value: "km",
    label: "Kilometres (km)",
  },

  {
    value: "mi",
    label: "Miles (mi)",
  },
];

// Supported charging search radius values
const searchRadiusValues = [
  5,
  10,
  20,
  30,
  50,
];

// Convert kilometres into the selected display unit
const formatDistance = (distanceKm, unit) => {
  if (unit === "mi") {
    const distanceMiles =
      distanceKm / 1.609344;

    return `${distanceMiles.toFixed(1)} mi`;
  }

  return `${distanceKm} km`;
};

// Display a section of related account preferences
const PreferenceSection = ({
  title,
  description,
  children,
}) => {
  return (
    <section className="wh-preference-section">
      <div className="wh-preference-section-header">
        <h2>{title}</h2>

        <p>{description}</p>
      </div>

      <div className="wh-preference-section-body">
        {children}
      </div>
    </section>
  );
};

// Display account preferences and save/reset controls
export default function PreferencesPage({
  preferences = null,
  isLoading = true,
  isSaving = false,
  isResetting = false,
  hasChanges = false,
  error = "",
  successMessage = "",
  onChange,
  onSave,
  onReset,
  onRetry,
}) {
  const [
    showResetConfirmation,
    setShowResetConfirmation,
  ] = useState(false);

  const isBusy =
    isLoading ||
    isSaving ||
    isResetting;

  // Convert radius labels without changing stored kilometre values
  const searchRadiusOptions =
    searchRadiusValues.map((radius) => ({
      value: String(radius),

      label: formatDistance(
        radius,
        preferences?.charging?.distanceUnit ?? "km",
      ),
    }));

  // Close confirmation before requesting a reset
  const handleConfirmReset = () => {
    if (isBusy) {
      return;
    }

    setShowResetConfirmation(false);

    onReset?.();
  };

  return (
    <div className="wh-preferences-page">
      <header className="wh-preferences-header">
        <div
          className="wh-preferences-header-icon"
          aria-hidden="true"
        >
          <Settings size={27} />
        </div>

        <div>
          <h1>Preferences</h1>

          <p>
            Personalize your WattHood experience
            with settings that suit you.
          </p>
        </div>
      </header>

      {isLoading ? (
        <div
          className="wh-preferences-state"
          role="status"
        >
          <LoaderCircle
            size={28}
            className="wh-preferences-spinner"
            aria-hidden="true"
          />

          <h2>Loading preferences</h2>

          <p>
            Retrieving your account settings.
          </p>
        </div>
      ) : !preferences ? (
        <div
          className="wh-preferences-state"
          role="alert"
        >
          <AlertCircle
            size={28}
            aria-hidden="true"
          />

          <h2>Unable to load preferences</h2>

          <p>
            {error ||
              "Your account preferences are currently unavailable."}
          </p>

          <button
            type="button"
            className="wh-preferences-button wh-preferences-secondary-button"
            onClick={onRetry}
          >
            <RotateCcw
              size={16}
              aria-hidden="true"
            />

            Try again
          </button>
        </div>
      ) : (
        <>
          <PreferenceSection
            title="Appearance & accessibility"
            description="Customize how WattHood looks and feels."
          >
            <AccountPreferenceRow
              icon={Moon}
              title="Application theme"
              description="WattHood's signature Electric Forest appearance."
              value="Electric Forest Dark"
              readOnly
            />

            <AccountPreferenceRow
              icon={Accessibility}
              title="Reduced motion"
              description="Choose how application animations are handled."
              value={preferences.appearance.reducedMotion}
              options={reducedMotionOptions}
              disabled={isBusy}
              onChange={(value) =>
                onChange?.(
                  "appearance",
                  "reducedMotion",
                  value,
                )
              }
            />
          </PreferenceSection>

          <PreferenceSection
            title="Language & region"
            description="Manage your regional display preferences."
          >
            <AccountPreferenceRow
              icon={Languages}
              title="Language"
              description="Language used throughout the application."
              value="English"
              readOnly
            />

            <AccountPreferenceRow
              icon={IndianRupee}
              title="Currency"
              description="Currency used for charging prices and payments."
              value="INR (₹)"
              readOnly
            />

            <AccountPreferenceRow
              icon={Clock3}
              title="Time zone"
              description="Preferred time zone for supported date and time displays."
              value={preferences.regional.timeZone}
              options={timeZoneOptions}
              disabled={isBusy}
              onChange={(value) =>
                onChange?.(
                  "regional",
                  "timeZone",
                  value,
                )
              }
            />
          </PreferenceSection>

          <PreferenceSection
            title="Charging preferences"
            description="Personalize your charging discovery experience."
          >
            <AccountPreferenceRow
              icon={Ruler}
              title="Distance unit"
              description="Choose how distances should be displayed."
              value={preferences.charging.distanceUnit}
              options={distanceUnitOptions}
              disabled={isBusy}
              onChange={(value) =>
                onChange?.(
                  "charging",
                  "distanceUnit",
                  value,
                )
              }
            />

            <AccountPreferenceRow
              icon={MapPin}
              title="Preferred search radius"
              description="Default radius for the upcoming nearby charger discovery feature."
              value={String(
                preferences.charging.searchRadiusKm,
              )}
              options={searchRadiusOptions}
              disabled={isBusy}
              onChange={(value) =>
                onChange?.(
                  "charging",
                  "searchRadiusKm",
                  Number(value),
                )
              }
            />
          </PreferenceSection>

          <div className="wh-preferences-information">
            <Info
              size={19}
              aria-hidden="true"
            />

            <div>
              <strong>About your preferences</strong>

              <p>
                Theme, language and currency are currently
                fixed. Charging discovery preferences will
                be used when nearby charger search becomes
                available.
              </p>
            </div>
          </div>

          {error && (
            <div
              className="wh-preferences-message is-error"
              role="alert"
            >
              <AlertCircle
                size={19}
                aria-hidden="true"
              />

              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div
              className="wh-preferences-message is-success"
              role="status"
            >
              <CheckCircle2
                size={19}
                aria-hidden="true"
              />

              <span>{successMessage}</span>
            </div>
          )}

          {showResetConfirmation && (
            <section
              className="wh-preferences-confirmation"
              aria-label="Confirm preference reset"
            >
              <div>
                <h3>Restore default preferences?</h3>

                <p>
                  Your saved preferences will return to
                  their default values. Any unsaved
                  changes will be discarded.
                </p>
              </div>

              <div className="wh-preferences-confirmation-actions">
                <button
                  type="button"
                  className="wh-preferences-button wh-preferences-secondary-button"
                  disabled={isBusy}
                  onClick={() =>
                    setShowResetConfirmation(false)
                  }
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="wh-preferences-button wh-preferences-primary-button"
                  disabled={isBusy}
                  onClick={handleConfirmReset}
                >
                  Restore defaults
                </button>
              </div>
            </section>
          )}

          <footer className="wh-preferences-footer">
            <div
              className="wh-preferences-save-status"
              aria-live="polite"
            >
              <span
                className={`wh-preferences-status-dot ${
                  hasChanges
                    ? "is-unsaved"
                    : "is-saved"
                }`}
              />

              <span>
                {isSaving
                  ? "Saving preferences..."
                  : isResetting
                    ? "Restoring defaults..."
                    : hasChanges
                      ? "You have unsaved changes"
                      : "All changes saved"}
              </span>
            </div>

            <div className="wh-preferences-footer-actions">
              <button
                type="button"
                className="wh-preferences-button wh-preferences-secondary-button"
                disabled={
                  isBusy ||
                  showResetConfirmation
                }
                onClick={() =>
                  setShowResetConfirmation(true)
                }
              >
                {isResetting ? (
                  <LoaderCircle
                    size={17}
                    className="wh-preferences-spinner"
                    aria-hidden="true"
                  />
                ) : (
                  <RotateCcw
                    size={17}
                    aria-hidden="true"
                  />
                )}

                Reset defaults
              </button>

              <button
                type="button"
                className="wh-preferences-button wh-preferences-primary-button"
                disabled={
                  isBusy ||
                  !hasChanges ||
                  showResetConfirmation
                }
                onClick={onSave}
              >
                {isSaving ? (
                  <LoaderCircle
                    size={17}
                    className="wh-preferences-spinner"
                    aria-hidden="true"
                  />
                ) : (
                  <Save
                    size={17}
                    aria-hidden="true"
                  />
                )}

                {isSaving
                  ? "Saving..."
                  : "Save preferences"}
              </button>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
