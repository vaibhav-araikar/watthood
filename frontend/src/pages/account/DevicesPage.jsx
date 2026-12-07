import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  Smartphone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  LogOut,
  Monitor,
  Info,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import { getAuthError } from "../../services/auth.service.js";

import DeviceSessionCard from "../../components/account/DeviceSessionCard.jsx";

import "./DevicesPage.css";

// Manage active authentication sessions
const DevicesPage = () => {
  const {
    loadDeviceSessions,
    signOutDevice,
    signOutOtherDevices,
  } = useAuth();

  const [sessions, setSessions] = useState([]);

  const [loading, setLoading] = useState(true);

  const [reloadKey, setReloadKey] = useState(0);

  const [pendingAction, setPendingAction] = useState(null);

  const [confirmation, setConfirmation] = useState(null);

  const [loadError, setLoadError] = useState("");

  const [actionError, setActionError] = useState("");

  const [success, setSuccess] = useState("");

  const actionLock = useRef(false);

  const confirmationRef = useRef(null);

  const currentSession = sessions.find(
    (session) => session.isCurrent,
  );

  const otherSessions = sessions.filter(
    (session) => !session.isCurrent,
  );

  const busy = loading || Boolean(pendingAction);

  // Retrieve current session information
  useEffect(() => {
    const controller = new AbortController();

    const fetchSessions = async () => {
      try {
        const result = await loadDeviceSessions(
          controller.signal,
        );

        if (!controller.signal.aborted) {
          setSessions(result);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(getAuthError(error));
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void fetchSessions();

    // Cancel pending list request when leaving the page
    return () => {
      controller.abort();
    };
  }, [loadDeviceSessions, reloadKey]);

  // Bring confirmation controls into focus
  useEffect(() => {
    if (confirmation) {
      confirmationRef.current?.focus();
    }
  }, [confirmation]);

  // Refresh the active session list
  const refreshSessions = () => {
    setSessions([]);
    setLoading(true);
    setLoadError("");
    setConfirmation(null);

    setReloadKey((previous) => previous + 1);
  };

  // Open confirmation for individual device revocation
  const requestDeviceSignOut = (session) => {
    if (busy || !currentSession || session.isCurrent) {
      return;
    }

    setConfirmation({
      type: "single",
      session,
    });

    setActionError("");
    setSuccess("");
  };

  // Open confirmation for bulk session revocation
  const requestBulkSignOut = () => {
    if (
      busy ||
      !currentSession ||
      otherSessions.length === 0
    ) {
      return;
    }

    setConfirmation({
      type: "others",
    });

    setActionError("");
    setSuccess("");
  };

  // Revoke selected authentication sessions
  const confirmSignOut = async () => {
    if (
      !confirmation ||
      !currentSession ||
      busy ||
      actionLock.current
    ) {
      return;
    }

    const action = confirmation;

    const currentSessionId = currentSession.id;

    // Prevent duplicate sign-out requests
    actionLock.current = true;

    setPendingAction(
      action.type === "others"
        ? "others"
        : action.session.id,
    );

    setConfirmation(null);
    setActionError("");
    setSuccess("");

    try {
      if (action.type === "others") {
        const response = await signOutOtherDevices(
          currentSessionId,
        );

        const count = response.data?.revokedSessions ?? 0;

        setSuccess(
          count === 0
            ? "No other active sessions found."
            : `${count} other session${count === 1 ? "" : "s"} signed out successfully.`,
        );
      } else {
        await signOutDevice(
          action.session.id,
          currentSessionId,
        );

        setSuccess("Device signed out successfully.");
      }
    } catch (error) {
      // Handle session state changes during revocation
      if (error.response?.status === 404) {
        setActionError(
          "This session is no longer available. The device list has been refreshed.",
        );
      } else if (!error.response && error.request) {
        setActionError(
          "Unable to confirm sign out. Check the refreshed session list before retrying.",
        );
      } else {
        setActionError(getAuthError(error));
      }
    } finally {
      // Fetch authoritative session state after the action
      refreshSessions();

      actionLock.current = false;

      setPendingAction(null);
    }
  };

  return (
    <div
      className="wh-devices-page"
      aria-busy={busy}
    >
      {/* Active devices page header */}
      <div className="wh-devices-header">
        <div className="wh-devices-header-icon">
          <Smartphone size={28} />
        </div>

        <div className="wh-devices-heading">
          <h2>Active devices</h2>

          <p>
            Manage devices signed in to your WattHood account.
          </p>
        </div>

        <button
          type="button"
          className="wh-devices-refresh"
          disabled={busy}
          onClick={() => {
            setSuccess("");
            setActionError("");
            refreshSessions();
          }}
        >
          <RefreshCw
            size={17}
            className={
              loading ? "wh-device-spinner" : ""
            }
          />

          Refresh
        </button>
      </div>

      <div className="wh-devices-divider" />

      {/* Success notification */}
      {success && (
        <div
          className="wh-devices-feedback is-success"
          role="status"
        >
          <CheckCircle2 size={20} />

          <span>{success}</span>
        </div>
      )}

      {/* Device management error */}
      {actionError && (
        <div
          className="wh-devices-feedback is-error"
          role="alert"
        >
          <AlertCircle size={20} />

          <span>{actionError}</span>
        </div>
      )}

      {/* Loading active sessions */}
      {loading ? (
        <div
          className="wh-devices-empty"
          role="status"
        >
          <LoaderCircle
            size={30}
            className="wh-device-spinner"
          />

          <h3>Loading devices...</h3>

          <p>Retrieving your active login sessions.</p>
        </div>
      ) : loadError ? (
        <div className="wh-devices-empty">
          <AlertCircle size={30} />

          <h3>Unable to load devices</h3>

          <p role="alert">{loadError}</p>

          <button
            type="button"
            className="wh-devices-refresh"
            onClick={refreshSessions}
          >
            <RefreshCw size={16} />

            Try again
          </button>
        </div>
      ) : (
        <>
          {/* Session summary */}
          <div className="wh-devices-stats">
            <div className="wh-devices-stat">
              <Monitor size={21} />

              <span>Listed sessions</span>

              <strong>{sessions.length}</strong>
            </div>

            <div className="wh-devices-stat">
              <Smartphone size={21} />

              <span>Other sessions listed</span>

              <strong>{otherSessions.length}</strong>
            </div>
          </div>

          {/* Current authentication session */}
          <section className="wh-devices-section">
            <h3>Current device</h3>

            {currentSession ? (
              <DeviceSessionCard
                session={currentSession}
                disabled
              />
            ) : (
              <div
                className="wh-devices-feedback"
                role="alert"
              >
                <Info size={19} />

                <span>
                  Your current session could not be identified.
                  Refresh the device list before performing
                  any sign-out actions.
                </span>
              </div>
            )}
          </section>

          {/* Other authentication sessions */}
          <section className="wh-devices-section">
            <h3>Other devices</h3>

            {otherSessions.length > 0 ? (
              <div className="wh-devices-list">
                {otherSessions.map((session) => (
                  <DeviceSessionCard
                    key={session.id}
                    session={session}
                    disabled={
                      busy ||
                      !currentSession ||
                      Boolean(confirmation)
                    }
                    revoking={
                      pendingAction === session.id
                    }
                    onSignOut={requestDeviceSignOut}
                  />
                ))}
              </div>
            ) : (
              <div className="wh-devices-empty">
                <ShieldCheck size={30} />

                <h3>No other active devices</h3>

                <p>
                  No other active sessions were found.
                </p>
              </div>
            )}
          </section>

          {/* Explain session listing limits */}
          {sessions.length >= 100 && (
            <div className="wh-devices-feedback">
              <Info size={19} />

              <span>
                Up to 100 sessions are displayed. Signing
                out all other devices also revokes sessions
                that are not displayed here.
              </span>
            </div>
          )}

          {/* Explain session activity information */}
          <div className="wh-devices-information">
            <Info size={17} />

            <p>
              Device details are estimated from browser
              information. Last refreshed does not represent
              real-time online status.
            </p>
          </div>

          {/* Bulk session management */}
          <div className="wh-devices-danger-zone">
            <div className="wh-devices-danger-heading">
              <ShieldAlert size={23} />

              <div>
                <h3>Don't recognize a device?</h3>

                <p>
                  Sign out all other devices without
                  affecting your current session.
                </p>
              </div>
            </div>

            <button
              type="button"
              className="wh-device-danger-button"
              disabled={
                busy ||
                !currentSession ||
                otherSessions.length === 0 ||
                Boolean(confirmation)
              }
              onClick={requestBulkSignOut}
            >
              {pendingAction === "others" ? (
                <LoaderCircle
                  size={18}
                  className="wh-device-spinner"
                />
              ) : (
                <LogOut size={18} />
              )}

              {pendingAction === "others"
                ? "Signing out..."
                : "Sign out all other devices"}
            </button>
          </div>

          {/* Confirm session revocation */}
          {confirmation && (
            <section
              ref={confirmationRef}
              tabIndex={-1}
              className="wh-devices-confirmation"
              aria-labelledby="device-confirmation-title"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setConfirmation(null);
                }
              }}
            >
              <div className="wh-devices-danger-heading">
                <ShieldAlert size={23} />

                <div>
                  <h3 id="device-confirmation-title">
                    {confirmation.type === "others"
                      ? "Sign out all other devices?"
                      : "Sign out this device?"}
                  </h3>

                  <p>
                    {confirmation.type === "others"
                      ? "All other sessions will be revoked. Your current session will remain active."
                      : `${confirmation.session.device?.os || "Unknown"} · ${confirmation.session.device?.browser || "Unknown"} will need to sign in again.`}
                  </p>
                </div>
              </div>

              <div className="wh-devices-confirm-actions">
                <button
                  type="button"
                  className="wh-devices-refresh"
                  onClick={() => setConfirmation(null)}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="wh-device-danger-button"
                  onClick={confirmSignOut}
                  disabled={busy}
                >
                  <LogOut size={17} />

                  Confirm sign out
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default DevicesPage;
