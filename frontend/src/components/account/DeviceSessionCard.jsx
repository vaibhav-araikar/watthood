import {
  Monitor,
  Smartphone,
  Tablet,
  HelpCircle,
  ShieldCheck,
  LogOut,
  LoaderCircle,
} from "lucide-react";

import { formatAccountDateTime } from "../../utils/accountPreferences.js";

// Select icon based on detected device type
const deviceIcons = {
  desktop: Monitor,
  mobile: Smartphone,
  tablet: Tablet,
  unknown: HelpCircle,
};

// Format authentication session timestamps
const formatSessionDate = (value, timeZone = "Asia/Kolkata") => {
  if (!value) {
    return "Unavailable";
  }

  const formattedDate = formatAccountDateTime(value, timeZone);

  if (formattedDate === "—") {
    return "Unavailable";
  }

  const timeZoneLabel = timeZone === "UTC" ? "UTC" : "IST";

  return `${formattedDate} ${timeZoneLabel}`;
};

// Display a single authentication session
const DeviceSessionCard = ({
  session,
  onSignOut,
  disabled = false,
  revoking = false,
  timeZone = "Asia/Kolkata",
}) => {
  const device = session.device || {};

  const Icon = deviceIcons[device.deviceType] || HelpCircle;

  const os = device.os || "Unknown";

  const browser = device.browser || "Unknown";

  const deviceName =
    os === "Unknown" && browser === "Unknown"
      ? "Unknown device"
      : `${os} · ${browser}`;

  return (
    <article
      className={`wh-device-card ${session.isCurrent ? "is-current" : ""}`}
    >
      <div className="wh-device-card-icon">
        <Icon size={25} />
      </div>

      <div className="wh-device-card-details">
        <div className="wh-device-card-heading">
          <h4>{deviceName}</h4>

          {session.isCurrent && (
            <span className="wh-device-current">
              <ShieldCheck size={14} />
              Current session
            </span>
          )}
        </div>

        <div className="wh-device-card-meta">
          <span>
            Signed in: {formatSessionDate(session.createdAt, timeZone)}
          </span>

          <span>
            Last refreshed: {formatSessionDate(session.lastUsedAt, timeZone)}
          </span>

          <span>Expires: {formatSessionDate(session.expiresAt, timeZone)}</span>
        </div>
      </div>

      {!session.isCurrent && (
        <button
          type="button"
          className="wh-device-danger-button"
          onClick={() => onSignOut(session)}
          disabled={disabled || revoking}
          aria-label={`Sign out ${deviceName} session`}
        >
          {revoking ? (
            <LoaderCircle size={16} className="wh-device-spinner" />
          ) : (
            <LogOut size={16} />
          )}

          {revoking ? "Signing out..." : "Sign out"}
        </button>
      )}
    </article>
  );
};

export default DeviceSessionCard;
