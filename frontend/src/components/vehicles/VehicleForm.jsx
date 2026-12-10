import { useState } from "react";

import { X, Save, LoaderCircle, AlertCircle } from "lucide-react";

import {
  VEHICLE_TYPES,
  CONNECTOR_TYPES,
  createEmptyVehicle,
} from "../../utils/vehicle.js";

import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";

// Generate editable vehicle form information
const getInitialValues = (vehicle) => {
  if (!vehicle) {
    return createEmptyVehicle();
  }

  return {
    manufacturer: vehicle.manufacturer,
    model: vehicle.model,
    nickname: vehicle.nickname || "",
    vehicleType: vehicle.vehicleType,
    batteryCapacityKWh: String(vehicle.batteryCapacityKWh),
    connectorTypes: [...vehicle.connectorTypes],
  };
};

// Add or edit electric vehicle information
const VehicleForm = ({ vehicle, saving, onSave, onCancel }) => {
  const [initialValues] = useState(() => getInitialValues(vehicle));

  const [values, setValues] = useState(initialValues);

  const [error, setError] = useState("");

  const hasChanges = JSON.stringify(values) !== JSON.stringify(initialValues);

  // Protect unsaved vehicle information
  useUnsavedChanges(hasChanges);

  // Handle vehicle input changes
  const handleChange = (event) => {
    const { name, value } = event.target;

    setValues((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
  };

  // Select or deselect charging connectors
  const handleConnectorChange = (connector) => {
    setValues((previous) => ({
      ...previous,

      connectorTypes: previous.connectorTypes.includes(connector)
        ? previous.connectorTypes.filter((value) => value !== connector)
        : [...previous.connectorTypes, connector],
    }));

    setError("");
  };

  // Validate vehicle information before submission
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (saving) {
      return;
    }

    const manufacturer = values.manufacturer.trim();

    const model = values.model.trim();

    const batteryCapacity = Number(values.batteryCapacityKWh);

    if (!manufacturer || !model) {
      setError("Enter vehicle manufacturer and model.");
      return;
    }

    if (
      !Number.isFinite(batteryCapacity) ||
      batteryCapacity < 0.1 ||
      batteryCapacity > 500
    ) {
      setError("Enter a battery capacity between 0.1 and 500 kWh.");
      return;
    }

    if (values.connectorTypes.length === 0) {
      setError("Select at least one charging connector.");
      return;
    }

    setError("");

    await onSave({
      manufacturer,
      model,
      nickname: values.nickname.trim(),
      vehicleType: values.vehicleType,
      batteryCapacityKWh: batteryCapacity,
      connectorTypes: values.connectorTypes,
    });
  };

  // Confirm cancellation when vehicle changes are unsaved
  const handleCancel = () => {
    if (hasChanges && !window.confirm("Discard unsaved vehicle changes?")) {
      return;
    }

    onCancel();
  };

  return (
    <section className="wh-vehicle-form-card">
      <div className="wh-vehicle-form-heading">
        <div>
          <h3>{vehicle ? "Edit vehicle" : "Add electric vehicle"}</h3>

          <p>Enter your EV details and charging compatibility.</p>
        </div>

        <button
          type="button"
          className="wh-vehicle-icon-button"
          aria-label="Close vehicle form"
          disabled={saving}
          onClick={handleCancel}
        >
          <X size={21} />
        </button>
      </div>

      <form onSubmit={handleSubmit} aria-busy={saving}>
        <fieldset className="wh-vehicle-form-fields" disabled={saving}>
          <div className="wh-vehicle-form-grid">
            <label className="wh-vehicle-field">
              Manufacturer
              <input
                name="manufacturer"
                value={values.manufacturer}
                onChange={handleChange}
                placeholder="e.g. Tata"
                maxLength={60}
                required
              />
            </label>

            <label className="wh-vehicle-field">
              Model
              <input
                name="model"
                value={values.model}
                onChange={handleChange}
                placeholder="e.g. Nexon EV"
                maxLength={80}
                required
              />
            </label>

            <label className="wh-vehicle-field">
              Nickname (optional)
              <input
                name="nickname"
                value={values.nickname}
                onChange={handleChange}
                placeholder="e.g. My daily EV"
                maxLength={40}
              />
            </label>

            <label className="wh-vehicle-field">
              Vehicle type
              <select
                name="vehicleType"
                value={values.vehicleType}
                onChange={handleChange}
              >
                {VEHICLE_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="wh-vehicle-field">
              Battery capacity (kWh)
              <input
                type="number"
                name="batteryCapacityKWh"
                value={values.batteryCapacityKWh}
                onChange={handleChange}
                placeholder="e.g. 40"
                min="0.1"
                max="500"
                step="any"
                required
              />
            </label>
          </div>

          {/* Select supported charging connectors */}
          <fieldset className="wh-connector-fieldset">
            <legend>Charging connectors</legend>

            <p>Select all connectors supported by your vehicle.</p>

            <div className="wh-connector-options">
              {CONNECTOR_TYPES.map((connector) => (
                <label
                  key={connector.value}
                  className={`wh-connector-option ${
                    values.connectorTypes.includes(connector.value)
                      ? "is-selected"
                      : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={values.connectorTypes.includes(connector.value)}
                    onChange={() => handleConnectorChange(connector.value)}
                  />

                  {connector.label}
                </label>
              ))}
            </div>
          </fieldset>
        </fieldset>

        {error && (
          <div className="wh-vehicle-error" role="alert">
            <AlertCircle size={18} />
            {error}
          </div>
        )}

        <div className="wh-vehicle-form-actions">
          <button
            type="button"
            className="wh-vehicle-secondary"
            onClick={handleCancel}
            disabled={saving}
          >
            Cancel
          </button>

          <button
            type="submit"
            className="wh-vehicle-primary"
            disabled={saving || (vehicle && !hasChanges)}
          >
            {saving ? (
              <LoaderCircle size={18} className="wh-route-spinner" />
            ) : (
              <Save size={18} />
            )}

            {saving ? "Saving..." : vehicle ? "Save changes" : "Add vehicle"}
          </button>
        </div>
      </form>
    </section>
  );
};

export default VehicleForm;
