import {
  Zap,
  MapPin,
  Settings,
  CalendarClock,
  Plus,
  Trash2,
  Save,
} from "lucide-react";

import { CONNECTORS, DAYS } from "../../utils/charger.js";

// Reusable labelled form input
const Field = ({ label, value, onChange, ...props }) => (
  <label className="wh-ch-field">
    <span>{label}</span>

    <input
      {...props}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>
);

// Reusable form checkbox
const Check = ({ checked, onChange, children }) => (
  <label className="wh-ch-check">
    <input
      type="checkbox"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />

    <span>{children}</span>
  </label>
);

const ChargerForm = ({
  form,
  onChange,
  onSave,
  onCancel,
  busy,
  hasChanges,
  existingConfiguration,
}) => {
  const config = form.configuration;

  // Update basic form fields
  const setField = (name, value) => {
    onChange({
      ...form,
      [name]: value,
    });
  };

  // Update installation address
  const setAddress = (name, value) => {
    setField("address", {
      ...form.address,
      [name]: value,
    });
  };

  // Update operational configuration
  const setConfig = (name, value) => {
    setField("configuration", {
      ...config,
      [name]: value,
    });
  };

  // Toggle connector selection
  const toggleConnector = (type, checked) => {
    setField(
      "connectorTypes",

      checked
        ? [...form.connectorTypes, type]
        : form.connectorTypes.filter((item) => item !== type),
    );
  };

  // Update individual weekly time slot
  const updateSlot = (index, name, value) => {
    setConfig(
      "operatingHours",

      config.operatingHours.map((slot, i) =>
        i === index ? { ...slot, [name]: value } : slot,
      ),
    );
  };

  return (
    <form
      className="wh-ch-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <fieldset disabled={busy}>
        <legend>
          <Zap size={19} />
          Charger information
        </legend>

        <div className="wh-ch-grid">
          <Field
            label="Charger name"
            value={form.name}
            onChange={(value) => setField("name", value)}
            placeholder="Home EV Charger"
            required
            minLength={2}
            maxLength={80}
          />

          <label className="wh-ch-field">
            <span>Charging type</span>

            <select
              value={form.chargingType}
              onChange={(event) => setField("chargingType", event.target.value)}
            >
              <option value="ac">AC charging</option>
              <option value="dc">DC charging</option>
            </select>
          </label>

          <Field
            label="Charging power (kW)"
            type="number"
            min="0.1"
            max="500"
            step="any"
            value={form.powerKW}
            onChange={(value) => setField("powerKW", value)}
            required
          />

          <Field
            label="Charging price (₹/kWh)"
            type="number"
            min="0.01"
            max="100"
            step="0.01"
            value={form.price}
            onChange={(value) => setField("price", value)}
            required
          />
        </div>

        <p className="wh-ch-hint">
          Enter the host's electricity charging price. WattHood's convenience
          fee will be calculated separately.
        </p>

        <label className="wh-ch-field">
          <span>Description</span>

          <textarea
            rows={3}
            maxLength={500}
            value={form.description}
            onChange={(event) => setField("description", event.target.value)}
          />
        </label>

        <div className="wh-ch-field">
          <span>Supported connectors</span>

          <div className="wh-ch-connector-grid">
            {Object.entries(CONNECTORS).map(([type, label]) => (
              <Check
                key={type}
                checked={form.connectorTypes.includes(type)}
                onChange={(checked) => toggleConnector(type, checked)}
              >
                {label}
              </Check>
            ))}
          </div>
        </div>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>
          <MapPin size={19} />
          Installation address
        </legend>

        <div className="wh-ch-grid">
          {[
            ["addressLine1", "Address line 1", 150, true],
            ["addressLine2", "Address line 2", 150, false],
            ["city", "City", 80, true],
            ["state", "State", 80, true],
          ].map(([name, label, maxLength, required]) => (
            <Field
              key={name}
              label={label}
              maxLength={maxLength}
              required={required}
              value={form.address[name]}
              onChange={(value) => setAddress(name, value)}
            />
          ))}

          <Field
            label="PIN code"
            value={form.address.postalCode}
            onChange={(value) => setAddress("postalCode", value)}
            inputMode="numeric"
            pattern="[1-9][0-9]{5}"
            maxLength={6}
            required
          />

          <Field label="Country" value="India" readOnly onChange={() => {}} />
        </div>

        <Field
          label="Nearby landmark"
          value={form.landmark}
          onChange={(value) => setField("landmark", value)}
          maxLength={150}
        />

        <label className="wh-ch-field">
          <span>Vehicle access instructions</span>

          <textarea
            rows={3}
            maxLength={500}
            value={form.accessInstructions}
            onChange={(event) =>
              setField("accessInstructions", event.target.value)
            }
          />
        </label>

        <Check
          checked={form.confirmsSafeAccess}
          onChange={(value) => setField("confirmsSafeAccess", value)}
        >
          I confirm that vehicles can safely access the charging equipment.
        </Check>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>
          <Settings size={19} />
          Equipment and metering
        </legend>

        {!existingConfiguration && (
          <Check
            checked={form.configurationEnabled}
            onChange={(value) => setField("configurationEnabled", value)}
          >
            Configure equipment and operating hours now
          </Check>
        )}

        {form.configurationEnabled && (
          <>
            <div className="wh-ch-grid">
              <Field
                label="Manufacturer"
                value={config.equipment.manufacturer}
                maxLength={80}
                required
                onChange={(value) =>
                  setConfig("equipment", {
                    ...config.equipment,
                    manufacturer: value,
                  })
                }
              />

              <Field
                label="Equipment model"
                value={config.equipment.model}
                maxLength={80}
                required
                onChange={(value) =>
                  setConfig("equipment", {
                    ...config.equipment,
                    model: value,
                  })
                }
              />
            </div>

            <label className="wh-ch-field">
              <span>Energy meter type</span>

              <select
                value={config.metering.type}
                onChange={(event) =>
                  setConfig("metering", {
                    type: event.target.value,
                  })
                }
              >
                <option value="not_configured">Not configured</option>

                <option value="integrated">Integrated charger meter</option>

                <option value="dedicated_external">
                  Dedicated external meter
                </option>
              </select>
            </label>

            {[
              [
                "acceptsElectricalSafetyRequirements",
                "I accept the electrical safety requirements.",
              ],
              [
                "confirmsEquipmentCondition",
                "I confirm the equipment is in suitable condition.",
              ],
              [
                "agreesToProvideEvidence",
                "I agree to provide verification evidence.",
              ],
            ].map(([name, label]) => (
              <Check
                key={name}
                checked={config.safety[name]}
                onChange={(value) =>
                  setConfig("safety", {
                    ...config.safety,
                    [name]: value,
                  })
                }
              >
                {label}
              </Check>
            ))}

            <div className="wh-ch-section-heading">
              <CalendarClock size={19} />
              <h3>Weekly operating hours</h3>
            </div>

            <p className="wh-ch-hint">
              All times use IST. Add separate slots for overnight operating
              hours. Use 24:00 for midnight closing.
            </p>

            {config.operatingHours.map((slot, index) => (
              <div className="wh-ch-time-row" key={index}>
                <label className="wh-ch-field">
                  <span>Day</span>

                  <select
                    value={slot.day}
                    onChange={(event) =>
                      updateSlot(index, "day", Number(event.target.value))
                    }
                  >
                    {DAYS.map((day, i) => (
                      <option key={day} value={i + 1}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>

                <Field
                  label="Opens"
                  type="time"
                  value={slot.opensAt}
                  onChange={(value) => updateSlot(index, "opensAt", value)}
                  required
                />

                <Field
                  label="Closes"
                  value={slot.closesAt}
                  onChange={(value) => updateSlot(index, "closesAt", value)}
                  pattern="(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)"
                  placeholder="20:00"
                  required
                />

                <button
                  type="button"
                  className="wh-ch-button wh-ch-danger"
                  aria-label={`Remove operating slot ${index + 1}`}
                  onClick={() =>
                    setConfig(
                      "operatingHours",
                      config.operatingHours.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}

            <button
              type="button"
              className="wh-ch-button"
              disabled={config.operatingHours.length >= 28}
              onClick={() =>
                setConfig("operatingHours", [
                  ...config.operatingHours,
                  {
                    day: 1,
                    opensAt: "08:00",
                    closesAt: "20:00",
                  },
                ])
              }
            >
              <Plus size={17} />
              Add operating slot
            </button>
          </>
        )}
      </fieldset>

      <div className="wh-ch-actions">
        <button
          type="button"
          className="wh-ch-button"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>

        <button
          type="submit"
          className="wh-ch-button wh-ch-primary"
          disabled={busy || !hasChanges}
        >
          <Save size={18} />
          {busy ? "Saving..." : "Save draft"}
        </button>
      </div>
    </form>
  );
};

export default ChargerForm;
