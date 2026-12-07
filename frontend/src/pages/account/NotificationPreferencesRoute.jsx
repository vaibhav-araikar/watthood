import {
  useEffect,
  useRef,
  useState,
} from "react";

import { useAuth } from "../../hooks/useAuth.js";

import { getAuthError } from "../../services/auth.service.js";

import NotificationsPage from "./NotificationsPage.jsx";

// Build a payload containing only changed preferences
const getPreferenceChanges = (
  savedPreferences,
  draftPreferences,
) => {
  const changes = {};

  if (!savedPreferences || !draftPreferences) {
    return changes;
  }

  for (const group of ["channels", "categories"]) {
    const groupChanges = {};

    for (const key of Object.keys(savedPreferences[group])) {
      if (
        savedPreferences[group][key] !==
        draftPreferences[group][key]
      ) {
        groupChanges[key] =
          draftPreferences[group][key];
      }
    }

    if (Object.keys(groupChanges).length > 0) {
      changes[group] = groupChanges;
    }
  }

  return changes;
};

// Manage notification preference requests and local state
export default function NotificationPreferencesRoute() {
  const {
    loadNotificationPreferences,
    saveNotificationPreferences,
    restoreNotificationDefaults,
  } = useAuth();

  const [savedPreferences, setSavedPreferences] =
    useState(null);

  const [draftPreferences, setDraftPreferences] =
    useState(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [isSaving, setIsSaving] =
    useState(false);

  const [isResetting, setIsResetting] =
    useState(false);

  const [error, setError] =
    useState("");

  const [successMessage, setSuccessMessage] =
    useState("");

  const [loadAttempt, setLoadAttempt] =
    useState(0);

  // Prevent duplicate save or reset requests
  const requestInProgress = useRef(false);

  const preferenceChanges = getPreferenceChanges(
    savedPreferences,
    draftPreferences,
  );

  const hasChanges =
    Object.keys(preferenceChanges).length > 0;

  // Retrieve saved notification preferences
  useEffect(() => {
    const controller = new AbortController();

    const loadPreferences = async () => {
      setIsLoading(true);

      setError("");

      setSuccessMessage("");

      try {
        const preferences =
          await loadNotificationPreferences(
            controller.signal,
          );

        if (controller.signal.aborted) {
          return;
        }

        setSavedPreferences(preferences);

        setDraftPreferences(preferences);
      } catch (requestError) {
        if (controller.signal.aborted) {
          return;
        }

        setSavedPreferences(null);

        setDraftPreferences(null);

        setError(
          getAuthError(requestError) ||
          "Unable to load notification preferences.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    loadPreferences();

    // Cancel pending reads when leaving the page
    return () => {
      controller.abort();
    };
  }, [
    loadNotificationPreferences,
    loadAttempt,
  ]);

  // Update the local draft without writing to the database
  const handlePreferenceChange = (
    group,
    key,
    value,
  ) => {
    if (
      requestInProgress.current ||
      isLoading ||
      typeof value !== "boolean"
    ) {
      return;
    }

    setDraftPreferences((currentPreferences) => {
      if (
        !currentPreferences ||
        !Object.hasOwn(currentPreferences, group) ||
        !Object.hasOwn(currentPreferences[group], key)
      ) {
        return currentPreferences;
      }

      return {
        ...currentPreferences,

        [group]: {
          ...currentPreferences[group],

          [key]: value,
        },
      };
    });

    setError("");

    setSuccessMessage("");
  };

  // Save only modified notification preferences
  const handleSave = async () => {
    if (
      requestInProgress.current ||
      isLoading ||
      !hasChanges
    ) {
      return;
    }

    requestInProgress.current = true;

    setIsSaving(true);

    setError("");

    setSuccessMessage("");

    try {
      const preferences =
        await saveNotificationPreferences(
          preferenceChanges,
        );

      // Synchronize the draft with the saved server response
      setSavedPreferences(preferences);

      setDraftPreferences(preferences);

      setSuccessMessage(
        "Notification preferences saved successfully.",
      );
    } catch (requestError) {
      // Keep the unsaved draft available for another attempt
      setError(
        getAuthError(requestError) ||
        "Unable to save notification preferences.",
      );
    } finally {
      requestInProgress.current = false;

      setIsSaving(false);
    }
  };

  // Reset saved preferences through the backend
  const handleReset = async () => {
    if (
      requestInProgress.current ||
      isLoading ||
      !savedPreferences
    ) {
      return;
    }

    requestInProgress.current = true;

    setIsResetting(true);

    setError("");

    setSuccessMessage("");

    try {
      const preferences =
        await restoreNotificationDefaults();

      // Replace both saved and unsaved preference values
      setSavedPreferences(preferences);

      setDraftPreferences(preferences);

      setSuccessMessage(
        "Default notification preferences restored.",
      );
    } catch (requestError) {
      // Preserve existing preferences when reset fails
      setError(
        getAuthError(requestError) ||
        "Unable to reset notification preferences.",
      );
    } finally {
      requestInProgress.current = false;

      setIsResetting(false);
    }
  };

  // Retry failed preference retrieval
  const handleRetry = () => {
    if (
      requestInProgress.current ||
      isLoading
    ) {
      return;
    }

    setIsLoading(true);

    setLoadAttempt(
      (currentAttempt) => currentAttempt + 1,
    );
  };

  return (
    <NotificationsPage
      preferences={draftPreferences}
      isLoading={isLoading}
      isSaving={isSaving}
      isResetting={isResetting}
      hasChanges={hasChanges}
      error={error}
      successMessage={successMessage}
      onChange={handlePreferenceChange}
      onSave={handleSave}
      onReset={handleReset}
      onRetry={handleRetry}
    />
  );
}
