// My Chargers page

import { useEffect, useRef, useState } from "react";

import { Link } from "react-router";

import {
  BatteryCharging,
  Plus,
  ArrowLeft,
  RefreshCw,
  MapPin,
  Pencil,
  Trash2,
  ShieldCheck,
  LoaderCircle,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";
import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";

import { chargerRequest } from "../../utils/authStore.js";

import { getChargerError } from "../../services/charger.service.js";

import {
  CONNECTORS,
  STATUS_LABELS,
  AVAILABILITY_LABELS,
  createChargerForm,
  getChargerChanges,
  formatChargerPrice,
} from "../../utils/charger.js";

import ChargerForm from "../../components/chargers/ChargerForm.jsx";
import ChargerEvidence from "../../components/chargers/ChargerEvidence.jsx";
import ChargerLocationMap from "../../components/chargers/ChargerLocationMap.jsx";
import ChargerLocationPicker from "../../components/chargers/ChargerLocationPicker.jsx";

import "./ChargersPage.css";

// Manage charging equipment for an approved host
const ChargerWorkspace = () => {
  const [chargers, setChargers] = useState([]);
  const [current, setCurrent] = useState(null);

  const [mode, setMode] = useState("list");

  const [form, setForm] = useState(null);
  const [originalForm, setOriginalForm] = useState(null);

  const [coordinates, setCoordinates] = useState({
    longitude: "",
    latitude: "",
  });

  const [evidence, setEvidence] = useState(null);
  const [preview, setPreview] = useState(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const actionRef = useRef(null);

  const hasChanges =
    mode === "edit" && JSON.stringify(form) !== JSON.stringify(originalForm);

  // Protect unsaved charger information
  useUnsavedChanges(hasChanges || mode === "location" || busy);

  // Retrieve chargers for the current authenticated account
  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      try {
        const result = await chargerRequest("list", [], controller.signal);

        if (!controller.signal.aborted) {
          setChargers(result);
          setError("");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = await getChargerError(error);

          if (!controller.signal.aborted) {
            setError(message);
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      controller.abort();
      actionRef.current?.abort();
    };
  }, []);

  // Prevent overlapping charger actions
  const runAction = async (action, message = "") => {
    if (actionRef.current) {
      return;
    }

    const controller = new AbortController();

    actionRef.current = controller;

    setBusy(true);
    setError("");
    setSuccess("");

    try {
      await action(controller.signal);

      if (!controller.signal.aborted && message) {
        setSuccess(message);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = await getChargerError(error);

        if (!controller.signal.aborted) {
          setError(message);
        }
      }
    } finally {
      if (actionRef.current === controller) {
        actionRef.current = null;
        setBusy(false);
      }
    }
  };

  // Synchronize selected charger with dashboard list
  const applyCharger = (charger) => {
    setCurrent(charger);

    setChargers((previous) => {
      if (previous.some((item) => item.id === charger.id)) {
        return previous.map((item) =>
          item.id === charger.id ? charger : item,
        );
      }

      return [charger, ...previous];
    });
  };

  // Retrieve current verification evidence
  const loadEvidence = async (charger, signal) => {
    const data = await chargerRequest("listEvidence", [charger.id], signal);

    // Avoid combining data from different charger revisions
    if (data.updatedAt !== charger.updatedAt) {
      throw new Error(
        "Charger changed in another session. Refresh and try again.",
      );
    }

    setEvidence(data.evidence);
  };

  // Open charger details
  const openCharger = async (id, signal) => {
    const charger = await chargerRequest("get", [id], signal);

    applyCharger(charger);

    setMode("detail");
    setForm(null);
    setOriginalForm(null);
    setEvidence(null);
    setPreview(null);

    await loadEvidence(charger, signal);
  };

  // Refresh dashboard or selected charger
  const refresh = () =>
    runAction(async (signal) => {
      if (current && mode === "detail") {
        await openCharger(current.id, signal);
      } else {
        setChargers(await chargerRequest("list", [], signal));
      }
    });

  // Create or edit a charger draft
  const startEdit = (charger = null) => {
    const initial = createChargerForm(charger);

    setCurrent(charger);
    setForm(initial);
    setOriginalForm(initial);

    setMode("edit");

    setPreview(null);
    setError("");
    setSuccess("");
  };

  // Return to charger dashboard
  const returnToList = () => {
    setMode("list");
    setCurrent(null);
    setEvidence(null);
    setPreview(null);
    setForm(null);
    setOriginalForm(null);
    setError("");
    setSuccess("");
  };

  // Discard unfinished form changes
  const cancelEdit = () => {
    if (hasChanges && !window.confirm("Discard unsaved charger changes?")) {
      return;
    }

    setForm(null);
    setOriginalForm(null);
    setError("");

    if (current) {
      setMode("detail");
    } else {
      returnToList();
    }
  };

  // Save only permitted and changed charger fields
  const saveDraft = () =>
    runAction(async (signal) => {
      const changes = getChargerChanges(form, current);

      if (current && Object.keys(changes).length === 0) {
        setForm(null);
        setOriginalForm(null);
        setMode("detail");
        setSuccess("No changes required.");

        return;
      }

      const resetsEvidence =
        current &&
        [
          "address",
          "chargingType",
          "connectorTypes",
          "powerKW",
          "configuration",
          "confirmsSafeAccess",
        ].some((field) => Object.hasOwn(changes, field));

      if (
        resetsEvidence &&
        !window.confirm(
          "These changes can reset location confirmation or uploaded evidence. Continue?",
        )
      ) {
        return;
      }

      const charger = current
        ? await chargerRequest("update", [current.id, changes], signal)
        : await chargerRequest("create", [changes], signal);

      applyCharger(charger);

      setForm(null);
      setOriginalForm(null);
      setMode("detail");
      setEvidence(null);
      setPreview(null);

      setSuccess("Charger draft saved successfully.");

      await loadEvidence(charger, signal);
    });

  // Start fixed installation location confirmation
  const startLocation = () => {
    const value = current.location?.coordinates;

    setCoordinates({
      longitude: String(value?.[0] ?? ""),
      latitude: String(value?.[1] ?? ""),
    });

    setMode("location");
    setError("");
    setSuccess("");
  };

  // Confirm independently obtained fixed coordinates
  const confirmLocation = (event) => {
    event.preventDefault();

    runAction(async (signal) => {
      const longitude = Number(coordinates.longitude);
      const latitude = Number(coordinates.latitude);

      if (
        !coordinates.longitude.trim() ||
        !coordinates.latitude.trim() ||
        !Number.isFinite(longitude) ||
        !Number.isFinite(latitude) ||
        longitude < -180 ||
        longitude > 180 ||
        latitude < -90 ||
        latitude > 90
      ) {
        throw new Error("Enter valid installation coordinates.");
      }

      if (
        evidence?.some((item) => item.uploaded) &&
        !window.confirm(
          "Confirming the location will reset existing evidence. Continue?",
        )
      ) {
        return;
      }

      const charger = await chargerRequest(
        "confirmLocation",
        [
          current.id,
          {
            longitude,
            latitude,
            expectedUpdatedAt: current.updatedAt,
          },
        ],
        signal,
      );

      applyCharger(charger);

      setMode("detail");
      setEvidence(null);
      setPreview(null);

      setSuccess("Fixed charger location confirmed.");

      await loadEvidence(charger, signal);
    });
  };

  // Synchronize evidence metadata and current revision
  const applyEvidence = (data) => {
    setEvidence((previous) =>
      previous.map((item) =>
        item.type === data.type
          ? {
              type: data.type,
              uploaded: data.uploaded,
              uploadedAt: data.uploadedAt,
            }
          : item,
      ),
    );

    applyCharger({
      ...current,
      updatedAt: data.updatedAt,
    });

    setPreview(null);
  };

  // Upload private verification evidence
  const uploadEvidence = (type, file) =>
    runAction(async (signal) => {
      const acceptedTypes = ["image/jpeg", "image/png", "image/webp"];

      if (!acceptedTypes.includes(file.type)) {
        throw new Error("Select a JPEG, PNG or WebP image.");
      }

      if (file.size === 0 || file.size > 5 * 1024 * 1024) {
        throw new Error("Image must be smaller than or equal to 5 MB.");
      }

      const data = await chargerRequest(
        "uploadEvidence",
        [current.id, type, file, current.updatedAt],
        signal,
      );

      applyEvidence(data);
    }, "Evidence uploaded successfully.");

  // Retrieve private verification image
  const viewEvidence = (type) =>
    runAction(async (signal) => {
      const blob = await chargerRequest(
        "getEvidence",
        [current.id, type],
        signal,
      );

      setPreview({ type, blob });
    });

  // Remove selected verification evidence
  const removeEvidence = (type) => {
    if (!window.confirm("Remove this evidence photograph?")) {
      return;
    }

    runAction(async (signal) => {
      const data = await chargerRequest(
        "removeEvidence",
        [current.id, type, current.updatedAt],
        signal,
      );

      applyEvidence(data);
    }, "Evidence removed successfully.");
  };

  // Submit charger application for independent review
  const submit = () => {
    if (
      !window.confirm(
        "Submit this charger for verification? Submitted applications cannot currently be edited.",
      )
    ) {
      return;
    }

    runAction(async (signal) => {
      const charger = await chargerRequest(
        "submit",
        [current.id, current.updatedAt],
        signal,
      );

      applyCharger(charger);
    }, "Charger submitted for verification.");
  };

  // Update approved charger availability
  const updateAvailability = (status) =>
    runAction(async (signal) => {
      const charger = await chargerRequest(
        "updateAvailability",
        [current.id, status, current.updatedAt],
        signal,
      );

      applyCharger(charger);
    }, "Charger availability updated.");

  // Archive an editable charger draft
  const removeCharger = () => {
    if (!window.confirm("Remove this charger draft?")) {
      return;
    }

    runAction(async (signal) => {
      await chargerRequest("remove", [current.id], signal);

      setChargers((previous) =>
        previous.filter((charger) => charger.id !== current.id),
      );

      returnToList();
    }, "Charger removed successfully.");
  };

  const editable = current?.status === "draft";

  return (
    <section className="wh-chargers-page">
      <header className="wh-ch-header">
        <div>
          <h2>My Chargers</h2>

          <p>Register and manage your EV charging equipment.</p>
        </div>

        {mode === "list" && (
          <div className="wh-ch-actions">
            <button
              type="button"
              className="wh-ch-button"
              disabled={busy || loading}
              onClick={refresh}
              aria-label="Refresh chargers"
            >
              <RefreshCw size={18} />
            </button>

            <button
              type="button"
              className="wh-ch-button wh-ch-primary"
              disabled={busy || loading}
              onClick={() => startEdit()}
            >
              <Plus size={19} />
              Add charger
            </button>
          </div>
        )}
      </header>

      {error && (
        <div className="wh-ch-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="wh-ch-success" role="status">
          {success}
        </div>
      )}

      {busy && (
        <p className="wh-ch-loading" role="status">
          <LoaderCircle size={18} />
          Updating charger information...
        </p>
      )}

      {loading ? (
        <p className="wh-ch-loading" role="status">
          <LoaderCircle size={22} />
          Loading chargers...
        </p>
      ) : mode === "list" ? (
        <>
          <div className="wh-ch-stats">
            {[
              ["Registered", chargers.length],
              [
                "Approved",
                chargers.filter((item) => item.status === "approved").length,
              ],
              [
                "Pending review",
                chargers.filter((item) => item.status === "pending_review")
                  .length,
              ],
            ].map(([label, count]) => (
              <div className="wh-ch-stat" key={label}>
                <span>{label}</span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>

          {chargers.length === 0 && !error ? (
            <div className="wh-ch-empty">
              <BatteryCharging size={44} />

              <h3>No chargers registered</h3>

              <p>
                Register your first EV charger to start the verification
                process.
              </p>

              <button
                type="button"
                className="wh-ch-button wh-ch-primary"
                disabled={busy}
                onClick={() => startEdit()}
              >
                <Plus size={18} />
                Register charger
              </button>
            </div>
          ) : (
            <div className="wh-ch-cards">
              {chargers.map((charger) => (
                <article key={charger.id} className="wh-ch-panel">
                  <div className="wh-ch-card-heading">
                    <div className="wh-ch-card-icon">
                      <BatteryCharging size={25} />
                    </div>

                    <div className="wh-ch-card-info">
                      <h3>{charger.name}</h3>

                      <p>
                        {charger.address.city}, {charger.address.state}
                      </p>
                    </div>

                    <span className={`wh-ch-status is-${charger.status}`}>
                      {STATUS_LABELS[charger.status]}
                    </span>
                  </div>

                  <div className="wh-ch-card-metrics">
                    <span>
                      {charger.chargingType.toUpperCase()}
                      {" · "}
                      {charger.powerKW} kW
                    </span>

                    <strong>
                      {formatChargerPrice(charger.pricePerKWhPaise)}
                    </strong>
                  </div>

                  <p className="wh-ch-hint">
                    {charger.connectorTypes
                      .map((type) => CONNECTORS[type] ?? type)
                      .join(", ")}
                  </p>

                  <div className="wh-ch-card-footer">
                    <span className="wh-ch-hint">
                      {AVAILABILITY_LABELS[charger.availabilityStatus]}
                    </span>

                    <button
                      type="button"
                      className="wh-ch-button"
                      disabled={busy}
                      onClick={() =>
                        runAction((signal) => openCharger(charger.id, signal))
                      }
                    >
                      {charger.status === "draft"
                        ? "Continue setup"
                        : "View charger"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : mode === "edit" ? (
        <>
          <h3>{current ? "Edit charger" : "Register charger"}</h3>

          <ChargerForm
            form={form}
            onChange={setForm}
            onSave={saveDraft}
            onCancel={cancelEdit}
            busy={busy}
            hasChanges={!current || hasChanges}
            existingConfiguration={Boolean(current?.configuration)}
          />
        </>
      ) : mode === "location" ? (
        <ChargerLocationPicker
          coordinates={coordinates}
          onChange={setCoordinates}
          onConfirm={confirmLocation}
          onCancel={() => setMode("detail")}
          busy={busy}
        />
      ) : (
        current && (
          <>
            <div className="wh-ch-actions">
              <button
                type="button"
                className="wh-ch-button"
                disabled={busy}
                onClick={returnToList}
              >
                <ArrowLeft size={18} />
                All chargers
              </button>

              <button
                type="button"
                className="wh-ch-button"
                disabled={busy}
                onClick={refresh}
              >
                <RefreshCw size={17} />
                Refresh
              </button>
            </div>

            <section className="wh-ch-panel">
              <div className="wh-ch-card-heading">
                <div className="wh-ch-card-icon">
                  <BatteryCharging size={26} />
                </div>

                <div className="wh-ch-card-info">
                  <h3>{current.name}</h3>

                  <p>
                    {current.powerKW} kW
                    {" · "}
                    {formatChargerPrice(current.pricePerKWhPaise)}
                  </p>
                </div>

                <span className={`wh-ch-status is-${current.status}`}>
                  {STATUS_LABELS[current.status]}
                </span>
              </div>

              <p className="wh-ch-hint">
                {current.address.addressLine1}
                {current.address.addressLine2 &&
                  `, ${current.address.addressLine2}`}
                {", "}
                {current.address.city}, {current.address.state}{" "}
                {current.address.postalCode}
              </p>

              <div className="wh-ch-grid">
                <div>
                  <span className="wh-ch-hint">Equipment</span>
                  <p>
                    {current.configuration
                      ? `${current.configuration.equipment.manufacturer} ${current.configuration.equipment.model}`
                      : "Not configured"}
                  </p>
                </div>

                <div>
                  <span className="wh-ch-hint">Weekly operating slots</span>
                  <p>{current.configuration?.operatingHours.length ?? 0}</p>
                </div>
              </div>

              {current.reviewNotes && (
                <p className="wh-ch-hint">
                  Review notes: {current.reviewNotes}
                </p>
              )}

              {editable && (
                <div className="wh-ch-actions">
                  <button
                    type="button"
                    className="wh-ch-button"
                    disabled={busy}
                    onClick={() => startEdit(current)}
                  >
                    <Pencil size={17} />
                    Edit information
                  </button>

                  <button
                    type="button"
                    className="wh-ch-button wh-ch-danger"
                    disabled={busy}
                    onClick={removeCharger}
                  >
                    <Trash2 size={17} />
                    Remove draft
                  </button>
                </div>
              )}
            </section>

            <ChargerLocationMap value={current.location?.coordinates ?? null} />

            <section className="wh-ch-panel">
              <div className="wh-ch-section-heading">
                <MapPin size={20} />
                <h3>Location confirmation</h3>
              </div>

              <p className="wh-ch-hint">
                {current.locationVerified
                  ? "Location independently verified."
                  : current.locationConfirmedAt
                    ? "Location confirmed by host. Verification pending."
                    : "Installation location not confirmed."}
              </p>

              {editable && (
                <button
                  type="button"
                  className="wh-ch-button"
                  disabled={busy}
                  onClick={startLocation}
                >
                  Confirm fixed location
                </button>
              )}
            </section>

            {evidence !== null ? (
              <ChargerEvidence
                evidence={evidence}
                editable={editable}
                busy={busy}
                preview={preview}
                onPreview={viewEvidence}
                onClosePreview={() => setPreview(null)}
                onUpload={uploadEvidence}
                onRemove={removeEvidence}
              />
            ) : (
              <section className="wh-ch-panel">
                <p>Evidence information not loaded.</p>

                <button
                  type="button"
                  className="wh-ch-button"
                  disabled={busy}
                  onClick={refresh}
                >
                  Reload evidence
                </button>
              </section>
            )}

            {editable && (
              <section className="wh-ch-panel">
                <div className="wh-ch-section-heading">
                  <ShieldCheck size={21} />
                  <h3>Submit for verification</h3>
                </div>

                <p className="wh-ch-hint">
                  Complete location confirmation, equipment, metering, safety
                  declarations, operating hours and all five evidence categories
                  before submission.
                </p>

                <button
                  type="button"
                  className="wh-ch-button wh-ch-primary"
                  disabled={busy || evidence === null}
                  onClick={submit}
                >
                  <ShieldCheck size={18} />
                  Submit charger
                </button>
              </section>
            )}

            {current.status === "pending_review" && (
              <section className="wh-ch-panel">
                <h3>Verification in progress</h3>

                <p className="wh-ch-hint">
                  Your charger remains offline until independently reviewed and
                  approved.
                </p>
              </section>
            )}

            {current.status === "approved" && (
              <section className="wh-ch-panel">
                <h3>Manage availability</h3>

                <p className="wh-ch-hint">
                  Current status:{" "}
                  {AVAILABILITY_LABELS[current.availabilityStatus]}
                </p>

                <div className="wh-ch-actions">
                  {["available", "offline", "maintenance"].map((status) => (
                    <button
                      key={status}
                      type="button"
                      className={`wh-ch-button ${
                        status === "available" ? "wh-ch-primary" : ""
                      }`}
                      disabled={
                        busy ||
                        current.availabilityStatus === "occupied" ||
                        current.availabilityStatus === status ||
                        (status === "available" && !current.locationVerified)
                      }
                      onClick={() => updateAvailability(status)}
                    >
                      {AVAILABILITY_LABELS[status]}
                    </button>
                  ))}
                </div>

                <p className="wh-ch-hint">
                  Booking functionality is not enabled yet.
                </p>
              </section>
            )}
          </>
        )
      )}
    </section>
  );
};

// Restrict charger management to verified host accounts
const ChargersPage = () => {
  const { user, isVerified } = useAuth();

  if (!isVerified || user?.role !== "verified_host") {
    return (
      <section className="wh-chargers-page">
        <div className="wh-ch-empty">
          <ShieldCheck size={42} />

          <h2>Host verification required</h2>

          <p>
            Only approved and verified hosts can register or manage charging
            equipment.
          </p>

          <Link to="/account/host" className="wh-ch-button wh-ch-primary">
            View host application
          </Link>
        </div>
      </section>
    );
  }

  return <ChargerWorkspace key={user.id} />;
};

export default ChargersPage;
