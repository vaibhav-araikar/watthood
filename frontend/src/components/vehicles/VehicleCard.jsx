import {
  CarFront,
  Bike,
  BatteryCharging,
  Plug,
  Pencil,
  Trash2,
  Star,
  CheckCircle2,
} from "lucide-react";

import { getConnectorLabel, getVehicleTypeLabel } from "../../utils/vehicle.js";

// Display registered electric vehicle information
const VehicleCard = ({ vehicle, disabled, onEdit, onRemove, onSetDefault }) => {
  const VehicleIcon = vehicle.vehicleType === "two_wheeler" ? Bike : CarFront;

  return (
    <article className="wh-vehicle-card">
      <div className="wh-vehicle-card-heading">
        <div className="wh-vehicle-icon">
          <VehicleIcon size={30} aria-hidden="true" />
        </div>

        <div className="wh-vehicle-identity">
          <h3>
            {vehicle.manufacturer} {vehicle.model}
          </h3>

          <p>{vehicle.nickname || getVehicleTypeLabel(vehicle.vehicleType)}</p>
        </div>

        {vehicle.isDefault && (
          <span className="wh-vehicle-default">
            <CheckCircle2 size={14} />
            Default
          </span>
        )}
      </div>

      <div className="wh-vehicle-specifications">
        <div className="wh-vehicle-specification">
          <BatteryCharging size={21} />

          <strong>{vehicle.batteryCapacityKWh} kWh</strong>

          <span>Battery capacity</span>
        </div>

        <div className="wh-vehicle-specification">
          <Plug size={21} />

          <strong>{vehicle.connectorTypes.length}</strong>

          <span>Charging connectors</span>
        </div>
      </div>

      {/* Display supported charging connectors */}
      <div className="wh-vehicle-connectors">
        {vehicle.connectorTypes.map((connector) => (
          <span className="wh-vehicle-connector" key={connector}>
            {getConnectorLabel(connector)}
          </span>
        ))}
      </div>

      <div className="wh-vehicle-card-actions">
        {vehicle.isDefault ? (
          <span className="wh-vehicle-preferred">
            <CheckCircle2 size={16} />
            Preferred vehicle
          </span>
        ) : (
          <button
            type="button"
            className="wh-vehicle-secondary"
            disabled={disabled}
            onClick={() => onSetDefault(vehicle)}
          >
            <Star size={16} />
            Set default
          </button>
        )}

        <div className="wh-vehicle-icon-actions">
          <button
            type="button"
            className="wh-vehicle-icon-button"
            aria-label={`Edit ${vehicle.manufacturer} ${vehicle.model}`}
            title="Edit vehicle"
            disabled={disabled}
            onClick={() => onEdit(vehicle)}
          >
            <Pencil size={18} />
          </button>

          <button
            type="button"
            className="wh-vehicle-icon-button wh-vehicle-danger"
            aria-label={`Remove ${vehicle.manufacturer} ${vehicle.model}`}
            title="Remove vehicle"
            disabled={disabled}
            onClick={() => onRemove(vehicle)}
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>
    </article>
  );
};

export default VehicleCard;
