import { useId } from "react";

// Reusable notification preference toggle
export default function NotificationPreferenceRow({
  icon: Icon,
  title,
  description,
  checked,
  onChange,
  disabled = false,
}) {
  const descriptionId = useId();

  return (
    <div className="wh-notification-row">
      <div className="wh-notification-row-icon">
        <Icon size={20} aria-hidden="true" />
      </div>

      <div className="wh-notification-row-content">
        <h4>{title}</h4>

        <p id={descriptionId}>{description}</p>
      </div>

      <button
        type="button"
        role="switch"
        aria-label={title}
        aria-describedby={descriptionId}
        aria-checked={checked}
        disabled={disabled}
        className={`wh-notification-switch ${
          checked ? "is-enabled" : ""
        }`}
        onClick={() => onChange(!checked)}
      >
        <span className="wh-notification-switch-thumb" />
      </button>
    </div>
  );
}
