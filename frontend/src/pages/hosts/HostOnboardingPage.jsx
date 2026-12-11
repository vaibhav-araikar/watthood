import { useEffect, useRef, useState } from "react";

import {
  House,
  MapPin,
  ShieldCheck,
  ClipboardCheck,
  Save,
  Send,
  Clock,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  RefreshCw,
  LockKeyhole,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import useUnsavedChanges from "../../hooks/useUnsavedChanges.js";

import {
  loadHostApplication,
  addHostApplication,
  editHostApplication,
  sendHostApplication,
} from "../../utils/authStore.js";

import { getHostError } from "../../services/host.service.js";

import {
  PROPERTY_TYPES,
  PROPERTY_AUTHORIZATION_TYPES,
  HOST_DECLARATIONS,
  HOST_STATUS,
  createHostForm,
  normalizeHostForm,
  validateHostForm,
  hasAcceptedDeclarations,
} from "../../utils/host.js";

import { Link } from "react-router";
import HostOtpVerification from "../../components/hosts/HostOtpVerification.jsx";

import "./HostOnboardingPage.css";

// Display host application and verification information
const HostOnboardingPage = () => {
  const { loadProfile } = useAuth();

  const [application, setApplication] = useState(null);
  const [form, setForm] = useState(createHostForm);
  const [savedForm, setSavedForm] = useState(createHostForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const actionLock = useRef(false);

  const editable = !application || application.status === "draft";

  const busy = loading || saving || submitting;

  const hasChanges =
    editable && JSON.stringify(form) !== JSON.stringify(savedForm);

  // Protect unsaved host application information
  useUnsavedChanges(hasChanges);

  const canSubmit =
    application?.status === "draft" &&
    !hasChanges &&
    hasAcceptedDeclarations(form) &&
    !busy &&
    !loadError;

  const status = application?.status === "pending_review"
    ? { label: "Email verification required", description: "Verify your registered email to activate your host account." }
    : application?.activationMethod === "email_otp" && application.status === "approved"
      ? { label: "Host account activated", description: "You can register charging equipment. Independent charger verification is still required." }
      : application ? HOST_STATUS[application.status] : null;

  // Retrieve saved host application
  useEffect(() => {
    const controller = new AbortController();

    const fetchApplication = async () => {
      setLoading(true);
      setLoadError("");

      try {
        const result = await loadHostApplication(controller.signal);

        if (controller.signal.aborted) {
          return;
        }

        const initialForm = createHostForm(result);

        setApplication(result);
        setForm(initialForm);
        setSavedForm(initialForm);
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(getHostError(error));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchApplication();

    return () => controller.abort();
  }, [reloadKey]);

  // Update general host application fields
  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
    setSuccess("");
    setConfirmSubmit(false);
  };

  // Update private charging location information
  const handleAddressChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,

      address: {
        ...previous.address,
        [name]: value,
      },
    }));

    setError("");
    setSuccess("");
    setConfirmSubmit(false);
  };

  // Update host application declarations
  const handleDeclarationChange = (key, checked) => {
    setForm((previous) => ({
      ...previous,

      declarations: {
        ...previous.declarations,
        [key]: checked,
      },
    }));

    setError("");
    setSuccess("");
    setConfirmSubmit(false);
  };

  // Save application information as a draft
  const handleSave = async (event) => {
    event.preventDefault();

    if (!editable || busy || actionLock.current) {
      return;
    }

    const data = normalizeHostForm(form);

    const validationError = validateHostForm(data);

    if (validationError) {
      setError(validationError);
      return;
    }

    actionLock.current = true;

    setSaving(true);
    setError("");
    setSuccess("");
    setConfirmSubmit(false);

    try {
      const result = application
        ? await editHostApplication(data)
        : await addHostApplication(data);

      const updatedForm = createHostForm(result);

      setApplication(result);
      setForm(updatedForm);
      setSavedForm(updatedForm);

      setSuccess("Host application draft saved successfully.");
    } catch (error) {
      setError(getHostError(error));
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  // Submit saved application for admin verification
  // Host activation now requires a separate email OTP before equipment review
  const handleSubmitApplication = async () => {
    if (!canSubmit || !confirmSubmit || actionLock.current) {
      return;
    }

    actionLock.current = true;

    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      const result = await sendHostApplication();

      const updatedForm = createHostForm(result.application);

      setApplication(result.application);
      setForm(updatedForm);
      setSavedForm(updatedForm);
      setConfirmSubmit(false);

      setSuccess("Application submitted. Verify your registered email to activate your host account.");

      // Synchronize updated account role after submission
      try {
        await loadProfile();
      } catch {
        setSuccess(
          "Application submitted. Refresh your profile to synchronize your updated account role.",
        );
      }
    } catch (error) {
      setError(getHostError(error));
    } finally {
      actionLock.current = false;
      setSubmitting(false);
    }
  };

  // Apply the activated application and synchronize the authenticated role
  const handleHostActivated = async (result) => {
    const updatedForm = createHostForm(result.application);
    setApplication(result.application);
    setForm(updatedForm);
    setSavedForm(updatedForm);
    setError("");
    setSuccess("Host account activated successfully. You can now register charging equipment.");
    try {
      await loadProfile();
    } catch {
      setSuccess("Host account activated. Use Refresh profile before opening My Chargers.");
    }
  };

  // Retrieve latest application status
  const handleRefresh = () => {
    if (busy || actionLock.current) {
      return;
    }

    if (hasChanges && !window.confirm("Discard unsaved application changes?")) {
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");
    setConfirmSubmit(false);

    setReloadKey((previous) => previous + 1);
  };

  return (
    <section className="wh-host-page" aria-busy={busy}>
      <header className="wh-host-heading">
        <div>
          <h2>Become a Host</h2>

          <p>Share your private EV charger with nearby drivers.</p>
        </div>

        <button
          type="button"
          className="wh-host-secondary"
          onClick={handleRefresh}
          disabled={busy}
        >
          <RefreshCw size={17} />
          Refresh status
        </button>
      </header>

      {loading ? (
        <div className="wh-host-loading" role="status">
          <LoaderCircle size={28} className="wh-route-spinner" />
          Loading your host application...
        </div>
      ) : loadError ? (
        <div className="wh-host-message is-error" role="alert">
          <AlertCircle size={19} />
          {loadError}
        </div>
      ) : (
        <>
          {/* Explain the host verification process */}
          <div className="wh-host-introduction">
            <ShieldCheck size={28} />

            <div>
              <h3>Safe and verified hosting</h3>

              <p>
                Your application and charging equipment must be verified before
                accepting bookings.
              </p>
            </div>
          </div>

          {/* Display current application status */}
          {status && (
            <div
              className={`wh-host-status is-${application.status}`}
              role="status"
            >
              {application.status === "approved" ? (
                <CheckCircle2 size={23} />
              ) : application.status === "rejected" ? (
                <AlertCircle size={23} />
              ) : application.status === "pending_review" ? (
                <Clock size={23} />
              ) : (
                <ClipboardCheck size={23} />
              )}

              <div>
                <strong>{status.label}</strong>

                <p>{status.description}</p>

                {application.reviewNotes && <p>{application.reviewNotes}</p>}
              </div>
            </div>
          )}

          {error && (
            <div className="wh-host-message is-error" role="alert">
              <AlertCircle size={18} />
              {error}
            </div>
          )}

          {success && (
            <div className="wh-host-message is-success" role="status">
              <CheckCircle2 size={18} />
              {success}
            </div>
          )}

          {application?.status === "pending_review" && (
            <HostOtpVerification
              key={application.id}
              onActivated={handleHostActivated}
            />
          )}

          {application?.status === "approved" && (
            <div className="wh-host-actions">
              <Link to="/account/chargers" className="wh-host-primary">
                Manage my chargers
              </Link>
            </div>
          )}

          <form className="wh-host-form" onSubmit={handleSave}>
            {/* General host application information */}
            <fieldset className="wh-host-card" disabled={!editable || busy}>
              <legend>
                <House size={20} />
                Host information
              </legend>

              <div className="wh-host-fields">
                <label className="wh-host-field is-full">
                  Host display name
                  <input
                    name="displayName"
                    value={form.displayName}
                    onChange={handleChange}
                    placeholder="Your charging host name"
                    minLength={2}
                    maxLength={80}
                    required
                  />
                </label>

                <label className="wh-host-field">
                  Property type
                  <select
                    name="propertyType"
                    value={form.propertyType}
                    onChange={handleChange}
                  >
                    {PROPERTY_TYPES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="wh-host-field">
                  Property authorization
                  <select
                    name="propertyAuthorization"
                    value={form.propertyAuthorization}
                    onChange={handleChange}
                  >
                    {PROPERTY_AUTHORIZATION_TYPES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </fieldset>

            {/* Private charging property address */}
            <fieldset className="wh-host-card" disabled={!editable || busy}>
              <legend>
                <MapPin size={20} />
                Charging location
              </legend>

              <div className="wh-host-privacy">
                <LockKeyhole size={16} />
                Your exact address will not be publicly displayed through this
                application.
              </div>

              <div className="wh-host-fields">
                <label className="wh-host-field is-full">
                  Address line 1
                  <input
                    name="addressLine1"
                    value={form.address.addressLine1}
                    onChange={handleAddressChange}
                    maxLength={150}
                    autoComplete="address-line1"
                    required
                  />
                </label>

                <label className="wh-host-field is-full">
                  Address line 2 (optional)
                  <input
                    name="addressLine2"
                    value={form.address.addressLine2}
                    onChange={handleAddressChange}
                    maxLength={150}
                    autoComplete="address-line2"
                  />
                </label>

                <label className="wh-host-field">
                  City
                  <input
                    name="city"
                    value={form.address.city}
                    onChange={handleAddressChange}
                    maxLength={80}
                    autoComplete="address-level2"
                    required
                  />
                </label>

                <label className="wh-host-field">
                  State
                  <input
                    name="state"
                    value={form.address.state}
                    onChange={handleAddressChange}
                    maxLength={80}
                    autoComplete="address-level1"
                    required
                  />
                </label>

                <label className="wh-host-field">
                  PIN code
                  <input
                    name="postalCode"
                    value={form.address.postalCode}
                    onChange={handleAddressChange}
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={6}
                    pattern="[1-9][0-9]{5}"
                    required
                  />
                </label>

                <label className="wh-host-field">
                  Country
                  <input value="India" readOnly />
                </label>
              </div>
            </fieldset>

            {/* Required host safety declarations */}
            <fieldset className="wh-host-card" disabled={!editable || busy}>
              <legend>
                <ClipboardCheck size={20} />
                Host declarations
              </legend>

              <div className="wh-host-declarations">
                {HOST_DECLARATIONS.map(({ key, label }) => (
                  <label key={key} className="wh-host-declaration">
                    <input
                      type="checkbox"
                      checked={form.declarations[key]}
                      onChange={(event) =>
                        handleDeclarationChange(key, event.target.checked)
                      }
                    />

                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {editable && (
              <>
                <div className="wh-host-actions">
                  <button
                    type="submit"
                    className="wh-host-secondary"
                    disabled={busy || (Boolean(application) && !hasChanges)}
                  >
                    {saving ? (
                      <LoaderCircle size={18} className="wh-route-spinner" />
                    ) : (
                      <Save size={18} />
                    )}

                    {saving ? "Saving..." : "Save draft"}
                  </button>

                  <button
                    type="button"
                    className="wh-host-primary"
                    disabled={!canSubmit}
                    onClick={() => setConfirmSubmit(true)}
                  >
                    <Send size={18} />
                    Submit for verification
                  </button>
                </div>

                {!canSubmit && !busy && (
                  <p className="wh-host-hint">
                    Save your application and accept all declarations before
                    submitting it for verification.
                  </p>
                )}

                {confirmSubmit && (
                  <div className="wh-host-confirmation">
                    <strong>Ready to submit?</strong>

                    <p>Your application cannot be edited after submission.</p>

                    <div className="wh-host-actions">
                      <button
                        type="button"
                        className="wh-host-secondary"
                        disabled={busy}
                        onClick={() => setConfirmSubmit(false)}
                      >
                        Cancel
                      </button>

                      <button
                        type="button"
                        className="wh-host-primary"
                        disabled={!canSubmit}
                        onClick={handleSubmitApplication}
                      >
                        {submitting ? "Submitting..." : "Confirm submission"}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </form>

          {!editable && (
            <div className="wh-host-privacy">
              <LockKeyhole size={18} />
              Application details are read-only after submission. You can
              refresh this page to check the latest status.
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default HostOnboardingPage;
