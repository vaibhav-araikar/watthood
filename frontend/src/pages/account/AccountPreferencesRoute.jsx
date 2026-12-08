import {
  useEffect,
  useRef,
  useState,
} from "react";

import useAuth from "../../hooks/useAuth.js";

import {
  getAuthError,
} from "../../services/auth.service.js";

import {
  SUPPORTED_ACCOUNT_PREFERENCES,
} from "../../utils/accountPreferences.js";

import PreferencesPage from "./PreferencesPage.jsx";

// Build a payload containing only modified preferences
const getPreferenceChanges = (
  savedPreferences,
  draftPreferences,
) => {
  const changes = {};

  if (!savedPreferences || !draftPreferences) {
    return changes;
  }

  for (const group of Object.keys(
    SUPPORTED_ACCOUNT_PREFERENCES,
  )) {
    const groupChanges = {};

    for (const key of Object.keys(
      SUPPORTED_ACCOUNT_PREFERENCES[group],
    )) {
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

// Manage account preference requests and local state
export default function AccountPreferencesRoute() {
  const {
    loadAccountPreferences,
    saveAccountPreferences,
    restoreAccountDefaults,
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
  const requestInProgress =
    useRef(false);

  const preferenceChanges =
    getPreferenceChanges(
      savedPreferences,
      draftPreferences,
    );

  const hasChanges =
    Object.keys(preferenceChanges).length > 0;

  // Retrieve saved account preferences
  useEffect(() => {
    const controller =
      new AbortController();

    const loadPreferences = async () => {
      setIsLoading(true);

      setError("");

      setSuccessMessage("");

      try {
        const preferences =
          await loadAccountPreferences(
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
            "Unable to load account preferences.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void loadPreferences();

    // Cancel pending reads when leaving the page
    return () => {
      controller.abort();
    };
  }, [
    loadAccountPreferences,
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
      isLoading
    ) {
      return;
    }

    // Reject unsupported preference groups and fields
    if (
      !Object.hasOwn(
        SUPPORTED_ACCOUNT_PREFERENCES,
        group,
      ) ||
      !Object.hasOwn(
        SUPPORTED_ACCOUNT_PREFERENCES[group],
        key,
      )
    ) {
      return;
    }

    // Validate the exact selected preference value
    const supportedValues =
      SUPPORTED_ACCOUNT_PREFERENCES[group][key];

    if (!supportedValues.includes(value)) {
      return;
    }

    setDraftPreferences(
      (currentPreferences) => {
        if (!currentPreferences) {
          return currentPreferences;
        }

        return {
          ...currentPreferences,

          [group]: {
            ...currentPreferences[group],

            [key]: value,
          },
        };
      },
    );

    setError("");

    setSuccessMessage("");
  };

  // Save only modified account preferences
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
        await saveAccountPreferences(
          preferenceChanges,
        );

      // Synchronize the draft with the saved server response
      setSavedPreferences(preferences);

      setDraftPreferences(preferences);

      setSuccessMessage(
        "Account preferences saved successfully.",
      );
    } catch (requestError) {
      // Keep unsaved preferences available for another attempt
      setError(
        getAuthError(requestError) ||
          "Unable to save account preferences.",
      );
    } finally {
      requestInProgress.current = false;

      setIsSaving(false);
    }
  };

  // Restore saved account preferences to default values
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
        await restoreAccountDefaults();

      // Replace both saved and unsaved preference values
      setSavedPreferences(preferences);

      setDraftPreferences(preferences);

      setSuccessMessage(
        "Default account preferences restored.",
      );
    } catch (requestError) {
      // Preserve existing preferences when reset fails
      setError(
        getAuthError(requestError) ||
          "Unable to reset account preferences.",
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
      (currentAttempt) =>
        currentAttempt + 1,
    );
  };

  return (
    <PreferencesPage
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
