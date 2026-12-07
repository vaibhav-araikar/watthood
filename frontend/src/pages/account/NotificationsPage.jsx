import { useState } from "react";

import {
  Bell,
  Mail,
  Smartphone,
  CalendarCheck,
  Zap,
  MapPin,
  Wallet,
  Gift,
  Megaphone,
  ShieldCheck,
  LockKeyhole,
  RotateCcw,
  Save,
  LoaderCircle,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";

import NotificationPreferenceRow from
  "../../components/account/NotificationPreferenceRow.jsx";

import "./NotificationsPage.css";

// Define notification channel information
const notificationChannels = [
  {
    key: "inApp",
    icon: Bell,
    title: "In-app notifications",
    description:
      "Receive optional updates inside WattHood.",
  },
  {
    key: "email",
    icon: Mail,
    title: "Email notifications",
    description:
      "Receive optional notifications in your email inbox.",
  },
  {
    key: "push",
    icon: Smartphone,
    title: "Push notifications",
    description:
      "Save your preference for future push notification support.",
  },
];

// Define notification category information
const notificationCategories = [
  {
    key: "bookingUpdates",
    icon: CalendarCheck,
    title: "Booking updates",
    description:
      "Receive optional booking reminders and updates.",
  },
  {
    key: "chargingUpdates",
    icon: Zap,
    title: "Charging updates",
    description:
      "Receive optional charging session reminders.",
  },
  {
    key: "nearbyChargingOpportunities",
    icon: MapPin,
    title: "Nearby charging opportunities",
    description:
      "Discover available charging opportunities near you.",
  },
  {
    key: "paymentUpdates",
    icon: Wallet,
    title: "Payment updates",
    description:
      "Receive optional payment and wallet reminders.",
  },
  {
    key: "offersAndPromotions",
    icon: Gift,
    title: "Offers and promotions",
    description:
      "Receive special offers, discounts and promotions.",
  },
  {
    key: "productUpdates",
    icon: Megaphone,
    title: "Product updates",
    description:
      "Stay informed about new features and improvements.",
  },
];

// Reusable notification preference section
function PreferenceSection({
  title,
  description,
  group,
  items,
  preferences,
  onChange,
  disabled,
}) {
  return (
    <section className="wh-notification-card">
      <div className="wh-notification-card-header">
        <h3>{title}</h3>

        <p>{description}</p>
      </div>

      <div className="wh-notification-list">
        {items.map((item) => (
          <NotificationPreferenceRow
            key={item.key}
            icon={item.icon}
            title={item.title}
            description={item.description}
            checked={preferences[group][item.key]}
            disabled={disabled}
            onChange={(value) =>
              onChange(group, item.key, value)
            }
          />
        ))}
      </div>
    </section>
  );
}

// Notification preferences presentation page
export default function NotificationsPage({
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
  const [showResetConfirmation, setShowResetConfirmation] =
    useState(false);

  const isBusy = isSaving || isResetting;

  // Confirm notification preference reset
  const handleReset = async () => {
    setShowResetConfirmation(false);

    await onReset();
  };

  return (
    <div className="wh-notifications-page">
      <header className="wh-notifications-header">
        <div className="wh-notifications-header-icon">
          <Bell size={26} aria-hidden="true" />
        </div>

        <div>
          <h2>Notifications</h2>

          <p>
            Manage how WattHood keeps you informed.
          </p>
        </div>
      </header>

      {error && (
        <div
          className="wh-notification-feedback is-error"
          role="alert"
        >
          <AlertCircle size={19} aria-hidden="true" />

          <span>{error}</span>
        </div>
      )}

      {successMessage && !error && (
        <div
          className="wh-notification-feedback is-success"
          role="status"
        >
          <CheckCircle2 size={19} aria-hidden="true" />

          <span>{successMessage}</span>
        </div>
      )}

      {isLoading ? (
        <div
          className="wh-notification-state"
          role="status"
        >
          <LoaderCircle
            size={28}
            className="wh-notification-spinner"
            aria-hidden="true"
          />

          <p>Loading notification preferences...</p>
        </div>
      ) : !preferences ? (
        <div className="wh-notification-state">
          <AlertCircle size={30} aria-hidden="true" />

          <h3>Unable to load preferences</h3>

          <p>
            Please try again to retrieve your settings.
          </p>

          <button
            type="button"
            className="wh-notification-primary-button"
            onClick={onRetry}
            disabled={!onRetry}
          >
            <RotateCcw size={17} aria-hidden="true" />

            Try again
          </button>
        </div>
      ) : (
        <>
          <PreferenceSection
            title="Notification channels"
            description="Choose how you prefer to receive notifications."
            group="channels"
            items={notificationChannels}
            preferences={preferences}
            onChange={onChange}
            disabled={isBusy || !onChange}
          />

          <PreferenceSection
            title="Notification categories"
            description="Personalize the optional updates that matter to you."
            group="categories"
            items={notificationCategories}
            preferences={preferences}
            onChange={onChange}
            disabled={isBusy || !onChange}
          />

          <section className="wh-notification-essential">
            <div className="wh-notification-essential-icon">
              <ShieldCheck size={24} aria-hidden="true" />
            </div>

            <div className="wh-notification-essential-content">
              <h3>Essential notifications</h3>

              <p>
                Security alerts and required transactional
                messages cannot be disabled using these
                optional preferences.
              </p>
            </div>

            <LockKeyhole
              size={18}
              className="wh-notification-lock"
              aria-hidden="true"
            />
          </section>

          {showResetConfirmation && (
            <section
              className="wh-notification-reset-confirmation"
              aria-labelledby="notification-reset-title"
            >
              <h3 id="notification-reset-title">
                Reset notification preferences?
              </h3>

              <p>
                Your saved notification preferences will
                return to their default values. Any
                unsaved changes will be discarded.
              </p>

              <div className="wh-notification-confirmation-actions">
                <button
                  type="button"
                  className="wh-notification-secondary-button"
                  disabled={isBusy}
                  onClick={() =>
                    setShowResetConfirmation(false)
                  }
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="wh-notification-primary-button"
                  disabled={isBusy || !onReset}
                  onClick={handleReset}
                >
                  Restore defaults
                </button>
              </div>
            </section>
          )}

          <footer className="wh-notification-footer">
            <div
              className="wh-notification-save-status"
              role="status"
            >
              {hasChanges ? (
                <span className="wh-notification-unsaved">
                  <span aria-hidden="true" />

                  Unsaved changes
                </span>
              ) : (
                <span>
                  Manage your preferences at any time.
                </span>
              )}
            </div>

            <div className="wh-notification-footer-actions">
              <button
                type="button"
                className="wh-notification-secondary-button"
                disabled={
                  isBusy ||
                  showResetConfirmation ||
                  !onReset
                }
                onClick={() =>
                  setShowResetConfirmation(true)
                }
              >
                {isResetting ? (
                  <LoaderCircle
                    size={17}
                    className="wh-notification-spinner"
                    aria-hidden="true"
                  />
                ) : (
                  <RotateCcw
                    size={17}
                    aria-hidden="true"
                  />
                )}

                {isResetting
                  ? "Resetting..."
                  : "Reset defaults"}
              </button>

              <button
                type="button"
                className="wh-notification-primary-button"
                disabled={
                  !hasChanges ||
                  isBusy ||
                  showResetConfirmation ||
                  !onSave
                }
                onClick={onSave}
              >
                {isSaving ? (
                  <LoaderCircle
                    size={18}
                    className="wh-notification-spinner"
                    aria-hidden="true"
                  />
                ) : (
                  <Save size={18} aria-hidden="true" />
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
