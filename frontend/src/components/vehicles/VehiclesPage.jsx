import { useEffect, useRef, useState } from "react";

import {
  CarFront,
  Plus,
  LoaderCircle,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Info,
} from "lucide-react";

import VehicleCard from "../../components/vehicles/VehicleCard.jsx";

import VehicleForm from "../../components/vehicles/VehicleForm.jsx";

import ConfirmationModal from "../../components/ui/ConfirmationModal.jsx";

import {
  loadVehicles,
  addVehicle,
  editVehicle,
  removeVehicle,
  selectDefaultVehicle,
} from "../../utils/authStore.js";

import { getVehicleError } from "../../services/vehicle.service.js";

import "./VehiclesPage.css";

// Manage electric vehicles belonging to authenticated user
const VehiclesPage = () => {
  const [vehicles, setVehicles] = useState([]);

  const [loading, setLoading] = useState(true);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");

  const [loadError, setLoadError] = useState("");

  const [success, setSuccess] = useState("");

  const [editor, setEditor] = useState(null);

  const [removeTarget, setRemoveTarget] = useState(null);

  const [reloadKey, setReloadKey] = useState(0);

  const actionLock = useRef(false);

  const busy = loading || saving;

  const hasDefault = vehicles.some((vehicle) => vehicle.isDefault);

  // Retrieve registered vehicles from backend
  useEffect(() => {
    const controller = new AbortController();

    const fetchVehicles = async () => {
      setLoading(true);
      setLoadError("");

      try {
        const result = await loadVehicles(controller.signal);

        if (!controller.signal.aborted) {
          setVehicles(result);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(getVehicleError(error));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchVehicles();

    return () => controller.abort();
  }, [reloadKey]);

  // Refresh the current vehicle list
  const refreshVehicles = () => {
    setLoading(true);

    setReloadKey((previous) => previous + 1);
  };

  // Open new vehicle form
  const handleAdd = () => {
    setError("");
    setSuccess("");

    setEditor({
      mode: "create",
      vehicle: null,
    });
  };

  // Open existing vehicle information for editing
  const handleEdit = (vehicle) => {
    setError("");
    setSuccess("");

    setEditor({
      mode: "edit",
      vehicle,
    });
  };

  // Execute a single vehicle modification at a time
  const runAction = async (action, message, afterSuccess) => {
    if (actionLock.current || loading) {
      return;
    }

    actionLock.current = true;

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      await action();

      afterSuccess?.();

      setSuccess(message);

      refreshVehicles();
    } catch (error) {
      setError(getVehicleError(error));

      if (error.response?.status === 409 || error.response?.status === 404) {
        refreshVehicles();
      }
    } finally {
      actionLock.current = false;

      setSaving(false);
    }
  };

  // Register or update vehicle information
  const handleSave = async (data) => {
    if (!editor) {
      return;
    }

    const isEditing = editor.mode === "edit";

    await runAction(
      () =>
        isEditing ? editVehicle(editor.vehicle.id, data) : addVehicle(data),

      isEditing
        ? "Vehicle updated successfully."
        : "Vehicle added successfully.",

      () => setEditor(null),
    );
  };

  // Archive selected electric vehicle
  const handleRemove = async () => {
    if (!removeTarget) {
      return;
    }

    const vehicleId = removeTarget.id;

    setRemoveTarget(null);

    await runAction(
      () => removeVehicle(vehicleId),
      "Vehicle removed successfully.",
    );
  };

  // Select preferred electric vehicle
  const handleSetDefault = async (vehicle) => {
    await runAction(
      () => selectDefaultVehicle(vehicle.id),
      "Default vehicle updated successfully.",
    );
  };

  return (
    <section className="wh-vehicles-page" aria-busy={busy}>
      <div className="wh-vehicles-heading">
        <div>
          <h2>My Vehicles</h2>

          <p>Manage your electric vehicles and charging preferences.</p>
        </div>

        <button
          type="button"
          className="wh-vehicle-primary"
          disabled={busy || Boolean(editor) || Boolean(loadError)}
          onClick={handleAdd}
        >
          <Plus size={19} />
          Add vehicle
        </button>
      </div>

      {error && (
        <div className="wh-vehicle-error" role="alert">
          <AlertCircle size={18} />
          {error}
        </div>
      )}

      {success && (
        <div className="wh-vehicle-success" role="status">
          <CheckCircle2 size={18} />
          {success}
        </div>
      )}

      {editor && (
        <VehicleForm
          key={editor.vehicle?.id ?? "new"}
          vehicle={editor.vehicle}
          saving={busy}
          onSave={handleSave}
          onCancel={() => {
            setEditor(null);
            setError("");
          }}
        />
      )}

      {loading ? (
        <div className="wh-vehicle-state" role="status">
          <LoaderCircle size={30} className="wh-route-spinner" />

          <h3>Loading your vehicles</h3>

          <p>Retrieving your registered electric vehicles...</p>
        </div>
      ) : loadError ? (
        <div className="wh-vehicle-state">
          <AlertCircle size={30} />

          <h3>Unable to load vehicles</h3>

          <p role="alert">{loadError}</p>

          <button
            type="button"
            className="wh-vehicle-secondary"
            disabled={saving}
            onClick={refreshVehicles}
          >
            <RefreshCw size={17} />
            Try again
          </button>
        </div>
      ) : vehicles.length === 0 ? (
        !editor && (
          <div className="wh-vehicle-state">
            <div className="wh-vehicle-empty-icon">
              <CarFront size={43} />
            </div>

            <h3>No vehicles registered</h3>

            <p>Add your electric vehicle to get started with WattHood.</p>

            <button
              type="button"
              className="wh-vehicle-primary"
              onClick={handleAdd}
              disabled={saving}
            >
              <Plus size={19} />
              Add your first vehicle
            </button>
          </div>
        )
      ) : (
        <>
          <div className="wh-vehicle-list-heading">
            <h3>Registered vehicles ({vehicles.length})</h3>

            <button
              type="button"
              className="wh-vehicle-icon-button"
              aria-label="Refresh vehicles"
              title="Refresh vehicles"
              onClick={refreshVehicles}
              disabled={busy || Boolean(editor)}
            >
              <RefreshCw size={18} />
            </button>
          </div>

          {!hasDefault && (
            <div className="wh-vehicle-info">
              <Info size={18} />
              Select a default vehicle for future charging discovery.
            </div>
          )}

          <div className="wh-vehicle-grid">
            {vehicles.map((vehicle) => (
              <VehicleCard
                key={vehicle.id}
                vehicle={vehicle}
                disabled={busy || Boolean(editor)}
                onEdit={handleEdit}
                onRemove={setRemoveTarget}
                onSetDefault={handleSetDefault}
              />
            ))}
          </div>
        </>
      )}

      <div className="wh-vehicle-info">
        <Info size={19} />
        Your vehicle specifications will help WattHood identify compatible
        chargers when charging discovery becomes available.
      </div>

      {/* Confirm vehicle removal */}
      {removeTarget && (
        <ConfirmationModal
          title="Remove electric vehicle?"
          description={`${removeTarget.manufacturer} ${removeTarget.model} will be removed from your active vehicle list. Historical records will be preserved.`}
          confirmText="Remove vehicle"
          cancelText="Cancel"
          onConfirm={handleRemove}
          onCancel={() => setRemoveTarget(null)}
        />
      )}
    </section>
  );
};

export default VehiclesPage;
