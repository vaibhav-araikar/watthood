import {
  useCallback,
  useEffect,
  useState,
} from "react";

import {
  getSnapshot,

  loadAccountPreferences as fetchPreferences,

  saveAccountPreferences as persistPreferences,

  restoreAccountDefaults as resetPreferences,
} from "../utils/authStore.js";

// Prevent preferences from crossing authenticated accounts
const assertCurrentAccount = (userId) => {
  const current = getSnapshot();

  if (
    !userId ||
    current.status !== "authenticated" ||
    current.user?.id !== userId ||
    !current.user?.emailVerified
  ) {
    throw new Error(
      "Your authenticated account has changed",
    );
  }
};

// Manage saved preferences throughout the application
export default function useAccountPreferences(
  authState,
) {
  const userId =
    authState.status === "authenticated" &&
    authState.user?.emailVerified
      ? authState.user.id
      : null;

  const [savedRecord, setSavedRecord] =
    useState(null);

  // Expose preferences only for the current account
  const accountPreferences =
    userId &&
    savedRecord?.userId === userId
      ? savedRecord.preferences
      : null;

  // Synchronize successfully retrieved or saved preferences
  const synchronizePreferences = useCallback(
    (preferences) => {
      assertCurrentAccount(userId);

      setSavedRecord({
        userId,
        preferences,
      });

      return preferences;
    },

    [userId],
  );

  // Load saved account preferences
  const loadAccountPreferences = useCallback(
    async (signal) => {
      assertCurrentAccount(userId);

      const preferences =
        await fetchPreferences(signal);

      signal?.throwIfAborted();

      return synchronizePreferences(
        preferences,
      );
    },

    [
      userId,
      synchronizePreferences,
    ],
  );

  // Apply preferences only after successful backend updates
  const saveAccountPreferences = useCallback(
    async (changes) => {
      assertCurrentAccount(userId);

      const preferences =
        await persistPreferences(changes);

      return synchronizePreferences(
        preferences,
      );
    },

    [
      userId,
      synchronizePreferences,
    ],
  );

  // Apply default preferences after successful backend reset
  const restoreAccountDefaults = useCallback(
    async () => {
      assertCurrentAccount(userId);

      const preferences =
        await resetPreferences();

      return synchronizePreferences(
        preferences,
      );
    },

    [
      userId,
      synchronizePreferences,
    ],
  );

  // Load preferences when a verified account becomes active
  useEffect(() => {
    if (!userId) {
      setSavedRecord(null);

      return;
    }

    const controller =
      new AbortController();

    void loadAccountPreferences(
      controller.signal,
    ).catch(() => {
      // Keep system defaults if initial retrieval fails
      // The preferences page provides explicit retry controls
    });

    return () => {
      controller.abort();
    };
  }, [
    userId,
    loadAccountPreferences,
  ]);

  // Apply the saved accessibility preference globally
  useEffect(() => {
    const reducedMotion =
      accountPreferences?.appearance.reducedMotion ??
      "system";

    document.documentElement.dataset.whReducedMotion =
      reducedMotion;

    return () => {
      delete document.documentElement.dataset.whReducedMotion;
    };
  }, [
    accountPreferences?.appearance.reducedMotion,
  ]);

  return {
    accountPreferences,
    loadAccountPreferences,
    saveAccountPreferences,
    restoreAccountDefaults,
  };
}
