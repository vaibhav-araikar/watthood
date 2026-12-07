import {
  Monitor,
  Smartphone,
  Tablet,
  HelpCircle,
  ShieldCheck,
  LogOut,
  LoaderCircle,
} from "lucide-react";

// Select icon based on detected device type
const deviceIcons = {
  desktop: Monitor,
  mobile: Smartphone,
  tablet: Tablet,
  unknown: HelpCircle,
};

// Format authentication session timestamps
const formatSessionDate = (value) => {
  if (!value) {
    return "Unavailable";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unavailable";
  }

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

// Display a single authentication session
const DeviceSessionCard = ({
  session,
  onSignOut,
  disabled = false,
  revoking = false,
}) => {
  const device = session.device || {};

  const Icon =
    deviceIcons[device.deviceType] || HelpCircle;

  const os = device.os || "Unknown";

  const browser = device.browser || "Unknown";

  const deviceName =
    os === "Unknown" && browser === "Unknown"
      ? "Unknown device"
      : `${os} · ${browser}`;

  return (
    <article
      className={`wh-device-card ${
        session.isCurrent ? "is-current" : ""
      }`}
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
            Signed in: {formatSessionDate(session.createdAt)}
          </span>

          <span>
            Last refreshed:{" "}
            {formatSessionDate(session.lastUsedAt)}
          </span>

          <span>
            Expires: {formatSessionDate(session.expiresAt)}
          </span>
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
            <LoaderCircle
              size={16}
              className="wh-device-spinner"
            />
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
