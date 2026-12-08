import { useId } from "react";

import {
  ChevronDown,
  LockKeyhole,
} from "lucide-react";

// Display an editable or read-only account preference
export default function AccountPreferenceRow({
  icon: Icon,
  title,
  description,
  value,
  options = [],
  onChange,
  disabled = false,
  readOnly = false,
}) {
  const controlId = useId();

  const descriptionId = useId();

  return (
    <div className="wh-preference-row">
      <div className="wh-preference-row-info">
        <div
          className="wh-preference-row-icon"
          aria-hidden="true"
        >
          {Icon && <Icon size={20} />}
        </div>

        <div className="wh-preference-row-content">
          {readOnly ? (
            <span className="wh-preference-row-title">
              {title}
            </span>
          ) : (
            <label
              htmlFor={controlId}
              className="wh-preference-row-title"
            >
              {title}
            </label>
          )}

          <p
            id={descriptionId}
            className="wh-preference-row-description"
          >
            {description}
          </p>
        </div>
      </div>

      {readOnly ? (
        <div className="wh-preference-readonly">
          <span>{value}</span>

          <LockKeyhole
            size={15}
            aria-hidden="true"
          />
        </div>
      ) : (
        <div className="wh-preference-select-wrapper">
          <select
            id={controlId}
            className="wh-preference-select"
            aria-describedby={descriptionId}
            value={value}
            disabled={disabled}
            onChange={(event) => {
              onChange?.(event.target.value);
            }}
          >
            {options.map((option) => (
              <option
                key={option.value}
                value={option.value}
              >
                {option.label}
              </option>
            ))}
          </select>

          <ChevronDown
            size={17}
            className="wh-preference-select-icon"
            aria-hidden="true"
          />
        </div>
      )}
    </div>
  );
}
