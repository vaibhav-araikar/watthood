import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  useBlocker,
  useOutletContext,
} from "react-router";

import {
  getSnapshot,
} from "../utils/authStore.js";

// Manage unsaved changes throughout the account layout
export const useAccountUnsavedChangesGuard = (
  userId,
) => {
  const dirtySources = useRef(new Set());

  const pendingLogout = useRef(null);

  const [hasUnsavedChanges, setHasUnsavedChanges] =
    useState(false);

  const [showLogoutConfirmation, setShowLogoutConfirmation] =
    useState(false);

  // Check whether the original account remains authenticated
  const isCurrentAccount = useCallback(() => {
    const current = getSnapshot();

    return (
      Boolean(userId) &&
      current.status === "authenticated" &&
      current.user?.id === userId &&
      current.user?.emailVerified === true
    );
  }, [userId]);

  // Register an account page containing unsaved changes
  const registerUnsavedChanges = useCallback(
    (source) => {
      dirtySources.current.add(source);

      setHasUnsavedChanges(
        dirtySources.current.size > 0,
      );

      // Remove the registration when changes are saved or discarded
      return () => {
        dirtySources.current.delete(source);

        setHasUnsavedChanges(
          dirtySources.current.size > 0,
        );
      };
    },
    [],
  );

  // Block internal navigation only when unsaved changes exist
  const shouldBlock = useCallback(
    ({ currentLocation, nextLocation }) => {
      // Never block mandatory authentication redirects
      if (!isCurrentAccount()) {
        return false;
      }

      if (dirtySources.current.size === 0) {
        return false;
      }

      // Allow hash-only navigation within the current page
      return (
        currentLocation.pathname !==
          nextLocation.pathname ||
        currentLocation.search !==
          nextLocation.search
      );
    },
    [isCurrentAccount],
  );

  const blocker = useBlocker(shouldBlock);

  // Protect browser refresh, tab closure and external navigation
  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }

    const handleBeforeUnload = (event) => {
      if (
        !isCurrentAccount() ||
        dirtySources.current.size === 0
      ) {
        return;
      }

      event.preventDefault();

      event.returnValue = "";
    };

    window.addEventListener(
      "beforeunload",
      handleBeforeUnload,
    );

    return () => {
      window.removeEventListener(
        "beforeunload",
        handleBeforeUnload,
      );
    };
  }, [
    hasUnsavedChanges,
    isCurrentAccount,
  ]);

  // Clear an obsolete blocked navigation after saving
  useEffect(() => {
    if (
      blocker.state === "blocked" &&
      !hasUnsavedChanges
    ) {
      blocker.reset();
    }
  }, [
    blocker,
    hasUnsavedChanges,
  ]);

  // Request confirmation before signing out
  const requestLogout = (logoutAction) => {
    if (typeof logoutAction !== "function") {
      return;
    }

    if (pendingLogout.current) {
      return;
    }

    if (
      !isCurrentAccount() ||
      dirtySources.current.size === 0
    ) {
      void logoutAction();

      return;
    }

    pendingLogout.current = logoutAction;

    setShowLogoutConfirmation(true);
  };

  // Cancel navigation or logout without losing entered values
  const stayOnPage = () => {
    pendingLogout.current = null;

    setShowLogoutConfirmation(false);

    if (blocker.state === "blocked") {
      blocker.reset();
    }
  };

  // Continue the confirmed navigation or logout action
  const discardChanges = () => {
    if (pendingLogout.current) {
      const logoutAction =
        pendingLogout.current;

      pendingLogout.current = null;

      setShowLogoutConfirmation(false);

      if (blocker.state === "blocked") {
        blocker.reset();
      }

      // Authentication state is cleared by the existing logout handler
      void logoutAction();

      return;
    }

    if (blocker.state === "blocked") {
      blocker.proceed();
    }
  };

  return {
    hasUnsavedChanges,

    registerUnsavedChanges,

    requestLogout,

    stayOnPage,

    discardChanges,

    isLogoutConfirmation:
      showLogoutConfirmation,

    showConfirmation:
      blocker.state === "blocked" ||
      showLogoutConfirmation,
  };
};

// Register unsaved changes from an individual account page
export default function useUnsavedChanges(
  hasChanges,
) {
  const context = useOutletContext();

  const registerUnsavedChanges =
    context?.registerUnsavedChanges;

  const source = useRef(Symbol("account-page"));

  // Register only while the current page contains unsaved changes
  useLayoutEffect(() => {
    if (
      !hasChanges ||
      typeof registerUnsavedChanges !== "function"
    ) {
      return;
    }

    return registerUnsavedChanges(
      source.current,
    );
  }, [
    hasChanges,
    registerUnsavedChanges,
  ]);
}
