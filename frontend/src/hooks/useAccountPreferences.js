import { useCallback, useEffect, useState } from "react";

import {
  getSnapshot,
  loadAccountPreferences as fetchPreferences,
  saveAccountPreferences as persistPreferences,
  restoreAccountDefaults as resetPreferences,
} from "../utils/authStore.js";

// Prevent preferences from crossing authenticated accounts
const assertCurrentAccount = (userId, sessionGeneration) => {
  const current = getSnapshot();

  if (
    !userId ||
    current.status !== "authenticated" ||
    current.user?.id !== userId ||
    current.sessionGeneration !== sessionGeneration ||
    !current.user?.emailVerified
  ) {
    throw new Error("Your authenticated account has changed");
  }
};

// Manage saved preferences throughout the application
export default function useAccountPreferences(authState) {
  const userId =
    authState.status === "authenticated" && authState.user?.emailVerified
      ? authState.user.id
      : null;

  // Identify the current authentication session
  const sessionGeneration = authState.sessionGeneration;

  const [savedRecord, setSavedRecord] = useState(null);

  // Expose preferences only for the current account
  const accountPreferences =
    userId &&
    savedRecord?.userId === userId &&
    savedRecord?.sessionGeneration === sessionGeneration
      ? savedRecord.preferences
      : null;

  // Synchronize successfully retrieved or saved preferences
  const synchronizePreferences = useCallback(
    (preferences) => {
      assertCurrentAccount(userId, sessionGeneration);

      setSavedRecord({
        userId,
        sessionGeneration,
        preferences,
      });

      return preferences;
    },

    [userId, sessionGeneration],
  );

  // Load saved account preferences
  const loadAccountPreferences = useCallback(
    async (signal) => {
      assertCurrentAccount(userId, sessionGeneration);

      signal?.throwIfAborted();

      const preferences = await fetchPreferences(signal);

      signal?.throwIfAborted();

      return synchronizePreferences(preferences);
    },

    [userId, sessionGeneration, synchronizePreferences],
  );

  // Apply preferences only after successful backend updates
  const saveAccountPreferences = useCallback(
    async (changes) => {
      assertCurrentAccount(userId, sessionGeneration);

      const preferences = await persistPreferences(changes);

      return synchronizePreferences(preferences);
    },

    [userId, sessionGeneration, synchronizePreferences],
  );

  // Apply default preferences after successful backend reset
  const restoreAccountDefaults = useCallback(async () => {
    assertCurrentAccount(userId, sessionGeneration);

    const preferences = await resetPreferences();

    return synchronizePreferences(preferences);
  }, [userId, sessionGeneration, synchronizePreferences]);

  // Load preferences when a verified account becomes active
  useEffect(() => {
    if (!userId) {
      setSavedRecord(null);

      return;
    }

    // Remove preference records belonging to previous sessions
    setSavedRecord((previous) => {
      if (
        previous?.userId === userId &&
        previous?.sessionGeneration === sessionGeneration
      ) {
        return previous;
      }

      return null;
    });

    const controller = new AbortController();

    void loadAccountPreferences(controller.signal).catch(() => {
      // Keep system defaults if initial retrieval fails
      // The preferences page provides explicit retry controls
    });

    return () => {
      controller.abort();
    };
  }, [userId, sessionGeneration, loadAccountPreferences]);

  // Apply the saved accessibility preference globally
  useEffect(() => {
    const reducedMotion =
      accountPreferences?.appearance?.reducedMotion ?? "system";

    document.documentElement.dataset.whReducedMotion = reducedMotion;

    return () => {
      delete document.documentElement.dataset.whReducedMotion;
    };
  }, [accountPreferences?.appearance?.reducedMotion]);

  return {
    accountPreferences,
    loadAccountPreferences,
    saveAccountPreferences,
    restoreAccountDefaults,
  };
}
