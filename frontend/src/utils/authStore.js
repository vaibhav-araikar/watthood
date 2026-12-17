import { discoveryApi } from "../services/discovery.service.js";
import {
  loginUser,
  refreshUser,
  logoutUser,
  getUserProfile,
  getAuthError,
} from "../services/auth.service.js";

import {
  updateUserProfile,
  uploadProfileImage,
  getProfileImage,
  removeProfileImage,
} from "../services/profile.service.js";

import { changeAccountPassword } from "../services/security.service.js";

import {
  getDeviceSessions,
  revokeDeviceSession,
  logoutOtherDeviceSessions,
} from "../services/deviceSession.service.js";

import {
  getNotificationPreferences,
  updateNotificationPreferences,
  resetNotificationPreferences,
} from "../services/notificationPreference.service.js";

import {
  getAccountPreferences,
  updateAccountPreferences,
  resetAccountPreferences,
} from "../services/accountPreference.service.js";

import { readAccountPreferences } from "./accountPreferences.js";

import {
  getVehicles,
  getVehicle,
  createVehicle,
  updateVehicle,
  archiveVehicle,
  setDefaultVehicle,
} from "../services/vehicle.service.js";

import {
  getHostApplication,
  createHostApplication,
  updateHostApplication,
  submitHostApplication,
} from "../services/host.service.js";

import { chargerApi } from "../services/charger.service.js";
import { requestEmailChangeApi, verifyEmailChangeApi } from "../services/emailChange.service.js";

// Store access token only in application memory
let accessToken = null;

// Maintain current authentication state
let authState = {
  user: null,
  status: "loading",
  sessionGeneration: 0,
  error: null,
  notice: null,
};

const listeners = new Set();

let restorePromise = null;

const AUTH_LOCK_NAME = "watthood-auth-session";

// Subscribe to authentication state changes
export const subscribe = (listener) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

// Get current authentication state
export const getSnapshot = () => authState;

// Notify components when authentication changes
const updateState = (newState) => {
  authState = {
    ...authState,
    ...newState,
  };

  listeners.forEach((listener) => listener());
};

// Get current in-memory access token
export const getAccessToken = () => accessToken;

// Coordinate authentication requests across browser tabs
const withAuthLock = async (operation) => {
  if (!navigator.locks) {
    throw new Error(
      "This browser does not support secure session coordination",
    );
  }

  return navigator.locks.request(AUTH_LOCK_NAME, operation);
};

// Read the session identity for client-side coordination only
const getTokenSessionId = (token) => {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );

    return typeof payload.sid === "string" && payload.sid ? payload.sid : null;
  } catch {
    return null;
  }
};

// Save authenticated session in memory
const saveSession = (data, preserveGeneration = false) => {
  if (
    typeof data?.accessToken !== "string" ||
    !data?.user?.id ||
    !getTokenSessionId(data.accessToken)
  ) {
    throw new Error("Invalid authentication response");
  }

  accessToken = data.accessToken;

  updateState({
    user: data.user,
    status: "authenticated",
    // Token refresh within the same session keeps its generation
    sessionGeneration: preserveGeneration
      ? authState.sessionGeneration
      : authState.sessionGeneration + 1,
    error: null,
    notice: null,
  });

  return data.user;
};

// Remove authentication state from memory
const clearSession = (
  status = "unauthenticated",
  error = null,
  notice = null,
) => {
  accessToken = null;

  updateState({
    user: null,
    status,
    sessionGeneration: authState.sessionGeneration + 1,
    error,
    notice,
  });
};

// Login user and save authentication state
export const login = async (credentials) => {
  return withAuthLock(async () => {
    const response = await loginUser(credentials);

    return saveSession(response.data);
  });
};

// Restore authentication using HttpOnly refresh cookie
export const restoreSession = () => {
  if (restorePromise) {
    return restorePromise;
  }

  restorePromise = withAuthLock(async () => {
    try {
      const response = await refreshUser();

      return saveSession(response.data);
    } catch (error) {
      if (error.response?.status === 401) {
        clearSession();

        return null;
      }

      clearSession("error", getAuthError(error));

      return null;
    }
  })
    .catch((error) => {
      clearSession("error", getAuthError(error));

      return null;
    })
    .finally(() => {
      restorePromise = null;
    });

  return restorePromise;
};

// Logout current browser session
export const logout = async () => {
  const expectedGeneration = authState.sessionGeneration;

  const expectedSessionId = getTokenSessionId(accessToken);

  return withAuthLock(async () => {
    // Do not let a queued logout terminate a newer local session
    if (
      authState.sessionGeneration !== expectedGeneration ||
      getTokenSessionId(accessToken) !== expectedSessionId
    ) {
      throw new Error("Authentication session changed");
    }

    // Clear local state when no authenticated session exists
    if (!expectedSessionId) {
      clearSession();

      return;
    }

    try {
      await logoutUser(expectedSessionId);
    } catch (error) {
      // Clear only the stale tab when the shared cookie belongs to another session
      if (
        error.response?.status === 409 &&
        error.response?.data?.code === "SESSION_MISMATCH"
      ) {
        clearSession();

        return;
      }

      throw error;
    }

    clearSession();
  });
};

// Execute authenticated requests with one session refresh retry
const runAuthenticatedRequest = async (
  operation,
  verifiedOnly = true,
  signal,
) => {
  const expectedUserId = authState.user?.id;
  const expectedGeneration = authState.sessionGeneration;
  const expectedSessionId = getTokenSessionId(accessToken);

  if (!expectedUserId || !expectedSessionId) {
    throw new Error("Authentication required");
  }

  return withAuthLock(async () => {
    signal?.throwIfAborted();

    // Prevent a queued request from accessing another account
    if (
      !accessToken ||
      authState.status !== "authenticated" ||
      authState.user?.id !== expectedUserId ||
      authState.sessionGeneration !== expectedGeneration ||
      getTokenSessionId(accessToken) !== expectedSessionId
    ) {
      throw new Error("Authentication session changed");
    }

    if (verifiedOnly && !authState.user?.emailVerified) {
      throw new Error("Email verification required");
    }

    try {
      const result = await operation(accessToken);
      signal?.throwIfAborted();
      return result;
    } catch (error) {
      // Retry only authentication failures
      if (error.response?.status !== 401) {
        throw error;
      }

      signal?.throwIfAborted();

      let response;

      // Refresh the session inside the existing authentication lock
      try {
        response = await refreshUser(expectedSessionId);
      } catch (refreshError) {
        if (
          refreshError.response?.status === 401 ||
          (refreshError.response?.status === 409 &&
            refreshError.response?.data?.code === "SESSION_MISMATCH")
        ) {
          clearSession();
        }

        throw refreshError;
      }

      // Never retry an old request against a different account
      if (
        response.data?.user?.id !== expectedUserId ||
        getTokenSessionId(response.data?.accessToken) !== expectedSessionId
      ) {
        clearSession();

        throw new Error("Authentication session changed");
      }

      saveSession(response.data, true);

      if (verifiedOnly && !authState.user?.emailVerified) {
        throw new Error("Email verification required");
      }

      signal?.throwIfAborted();

      // Retry the original request only once
      try {
        const result = await operation(accessToken);
        signal?.throwIfAborted();
        return result;
      } catch (retryError) {
        if (retryError.response?.status === 401) {
          clearSession();
        }

        throw retryError;
      }
    }
  });
};

// Fetch latest profile from backend
export const loadProfile = async () => {
  return runAuthenticatedRequest(async (token) => {
    const response = await getUserProfile(token);

    // Never replace the local user with a different account response
    if (response.data?.user?.id !== authState.user?.id) {
      throw new Error("Authentication session changed");
    }

    updateState({
      user: response.data.user,
      error: null,
    });

    return response.data.user;
  }, false);
};

// Update personal information
export const updateProfile = async (profileData) => {
  return runAuthenticatedRequest(async (token) => {
    const response = await updateUserProfile(token, profileData);

    // Never replace the local user with a different account response
    if (response.data?.user?.id !== authState.user?.id) {
      throw new Error("Authentication session changed");
    }

    updateState({
      user: response.data.user,
      error: null,
    });

    return response.data.user;
  });
};

// Upload or replace account profile picture
export const uploadProfilePhoto = async (imageFile) => {
  return runAuthenticatedRequest(async (token) => {
    const response = await uploadProfileImage(token, imageFile);

    const profileImage = response.data.profileImage;

    updateState({
      user: {
        ...authState.user,
        profileImage,
      },

      error: null,
    });

    return profileImage;
  });
};

// Retrieve account profile picture
export const loadProfilePhoto = async (signal) => {
  return runAuthenticatedRequest(
    (token) => getProfileImage(token, signal),
    true,
    signal,
  );
};

// Remove account profile picture
export const removeProfilePhoto = async () => {
  return runAuthenticatedRequest(async (token) => {
    await removeProfileImage(token);

    updateState({
      user: {
        ...authState.user,
        profileImage: null,
      },

      error: null,
    });

    return true;
  });
};

// Change password and clear revoked authentication session
export const changePassword = async (passwordData) => {
  return runAuthenticatedRequest(async (token) => {
    const response = await changeAccountPassword(token, passwordData);

    if (response?.success !== true || response?.data?.requiresLogin !== true) {
      throw new Error("Unexpected password change response");
    }

    // Remove revoked access token and user state
    clearSession(
      "unauthenticated",
      null,
      "Password changed successfully. Please sign in again using your new password.",
    );

    return response;
  });
};

// Retrieve active authentication sessions
export const loadDeviceSessions = async (signal) => {
  return runAuthenticatedRequest(
    async (token) => {
      const response = await getDeviceSessions(token, signal);

      if (
        response?.success !== true ||
        !Array.isArray(response?.data?.sessions)
      ) {
        throw new Error("Invalid device session response");
      }

      return response.data.sessions;
    },
    true,
    signal,
  );
};

// Prevent device actions if the browser session has changed
const assertCurrentDeviceSession = (token, expectedSessionId) => {
  if (!expectedSessionId || getTokenSessionId(token) !== expectedSessionId) {
    throw new Error(
      "Authentication session changed. Refresh your devices and try again.",
    );
  }
};

// Sign out an individual device
export const signOutDevice = async (sessionId, currentSessionId) => {
  if (!sessionId || sessionId === currentSessionId) {
    throw new Error("Use the regular sign-out option for your current device");
  }

  return runAuthenticatedRequest(async (token) => {
    assertCurrentDeviceSession(token, currentSessionId);

    const response = await revokeDeviceSession(token, sessionId);

    if (response?.success !== true) {
      throw new Error("Unable to revoke device session");
    }

    return response;
  });
};

// Sign out all other devices
export const signOutOtherDevices = async (currentSessionId) => {
  return runAuthenticatedRequest(async (token) => {
    assertCurrentDeviceSession(token, currentSessionId);

    const response = await logoutOtherDeviceSessions(token);

    if (response?.success !== true) {
      throw new Error("Unable to revoke other sessions");
    }

    return response;
  });
};

// Validate notification preference API responses
const readNotificationPreferences = (response) => {
  const preferences = response?.data?.preferences;

  const supportedGroups = {
    channels: ["inApp", "email", "push"],

    categories: [
      "bookingUpdates",
      "chargingUpdates",
      "nearbyChargingOpportunities",
      "paymentUpdates",
      "offersAndPromotions",
      "productUpdates",
    ],
  };

  if (response?.success !== true || !preferences) {
    throw new Error("Invalid notification preference response");
  }

  const result = {};

  for (const group of Object.keys(supportedGroups)) {
    result[group] = {};

    for (const key of supportedGroups[group]) {
      const value = preferences[group]?.[key];

      if (typeof value !== "boolean") {
        throw new Error("Invalid notification preference response");
      }

      result[group][key] = value;
    }
  }

  return {
    ...result,

    updatedAt: preferences.updatedAt ?? null,
  };
};

// Retrieve notification preferences using authenticated requests
export const loadNotificationPreferences = async (signal) => {
  return runAuthenticatedRequest(
    async (token) => {
      const response = await getNotificationPreferences(token, signal);

      return readNotificationPreferences(response);
    },
    true,
    signal,
  );
};

// Save selected notification preferences
export const saveNotificationPreferences = async (preferences) => {
  return runAuthenticatedRequest(async (token) => {
    const response = await updateNotificationPreferences(token, preferences);

    return readNotificationPreferences(response);
  });
};

// Restore default notification preferences
export const restoreNotificationDefaults = async () => {
  return runAuthenticatedRequest(async (token) => {
    const response = await resetNotificationPreferences(token);

    return readNotificationPreferences(response);
  });
};

// Retrieve authenticated user's account preferences
export const loadAccountPreferences = async (signal) => {
  return runAuthenticatedRequest(
    async (token) => {
      const response = await getAccountPreferences(token, signal);

      return readAccountPreferences(response);
    },

    true,

    signal,
  );
};

// Save selected account preferences
export const saveAccountPreferences = async (preferences) => {
  return runAuthenticatedRequest(
    async (token) => {
      const response = await updateAccountPreferences(token, preferences);

      return readAccountPreferences(response);
    },

    true,
  );
};

// Restore default account preferences
export const restoreAccountDefaults = async () => {
  return runAuthenticatedRequest(
    async (token) => {
      const response = await resetAccountPreferences(token);

      return readAccountPreferences(response);
    },

    true,
  );
};

// Retrieve vehicles using authenticated session
export const loadVehicles = (signal) =>
  runAuthenticatedRequest(
    async (token) => {
      const response = await getVehicles(token, signal);

      return response.data.vehicles;
    },
    true,
    signal,
  );

// Retrieve individual vehicle information
export const loadVehicle = (vehicleId, signal) =>
  runAuthenticatedRequest(
    async (token) => {
      const response = await getVehicle(token, vehicleId, signal);

      return response.data.vehicle;
    },
    true,
    signal,
  );

// Register an electric vehicle
export const addVehicle = (vehicleData) =>
  runAuthenticatedRequest(async (token) => {
    const response = await createVehicle(token, vehicleData);

    return response.data.vehicle;
  }, true);

// Update electric vehicle information
export const editVehicle = (vehicleId, vehicleData) =>
  runAuthenticatedRequest(async (token) => {
    const response = await updateVehicle(token, vehicleId, vehicleData);

    return response.data.vehicle;
  }, true);

// Archive registered vehicle
export const removeVehicle = (vehicleId) =>
  runAuthenticatedRequest(async (token) => {
    return archiveVehicle(token, vehicleId);
  }, true);

// Update preferred electric vehicle
export const selectDefaultVehicle = (vehicleId) =>
  runAuthenticatedRequest(async (token) => {
    const response = await setDefaultVehicle(token, vehicleId);

    return response.data.vehicle;
  }, true);

// Retrieve host application using authenticated session
export const loadHostApplication = (signal) =>
  runAuthenticatedRequest(
    async (token) => {
      const response = await getHostApplication(token, signal);

      return response.data.application;
    },
    true,
    signal,
  );

// Save a new host application draft
export const addHostApplication = (data) =>
  runAuthenticatedRequest(async (token) => {
    const response = await createHostApplication(token, data);

    return response.data.application;
  }, true);

// Update saved host application information
export const editHostApplication = (data) =>
  runAuthenticatedRequest(async (token) => {
    const response = await updateHostApplication(token, data);

    return response.data.application;
  }, true);

// Submit saved application for verification
export const sendHostApplication = () =>
  runAuthenticatedRequest(async (token) => {
    const response = await submitHostApplication(token);

    return response.data;
  }, true);

// Perform discovery reads using the same session identity and refresh guard
export const discoveryRequest = (operation, args, signal) => {
  if (!Object.hasOwn(discoveryApi, operation)) {
    throw new Error("Unsupported discovery operation.");
  }
  return runAuthenticatedRequest(
    (token) => discoveryApi[operation](token, args, signal), true, signal,
  );
};

// Perform charger operations using the current authenticated session
export const chargerRequest = async (operation, args = [], signal) => {
  if (!Object.hasOwn(chargerApi, operation)) {
    throw new Error("Unsupported charger operation.");
  }

  return runAuthenticatedRequest(
    (token) => chargerApi[operation](token, args, signal),
    true,
    signal,
  );
};

import {
  requestHostOtp as requestHostOtpApi,
  verifyHostOtp as verifyHostOtpApi,
} from "../services/host.service.js";

// Request a host activation OTP using the current authenticated session
export const requestHostActivationOtp = async (signal) => {
  return runAuthenticatedRequest(async (token) => {
    const response = await requestHostOtpApi(token, signal);
    if (response?.success !== true || !response.data?.challengeId) {
      throw new Error("Unexpected host OTP response");
    }
    return response.data;
  }, true, signal);
};

// Verify a host activation OTP using the current authenticated session
export const verifyHostActivationOtp = async (data, signal) => {
  return runAuthenticatedRequest(async (token) => {
    const response = await verifyHostOtpApi(token, data, signal);
    if (response?.success !== true || response.data?.role !== "verified_host" ||
        response.data?.application?.status !== "approved") {
      throw new Error("Unexpected host activation response");
    }
    return response.data;
  }, true, signal);
};

// Request email change codes using the current authenticated session
export const requestAccountEmailChange = (data, signal) =>
  runAuthenticatedRequest((token) => requestEmailChangeApi(token, data, signal), true, signal);

// Clear revoked local authentication state while holding the auth lock
export const verifyAccountEmailChange = (data) =>
  runAuthenticatedRequest(async (token) => {
    const response = await verifyEmailChangeApi(token, data);
    if (response?.success !== true || response?.data?.requiresLogin !== true) {
      throw new Error("Unexpected email change response");
    }
    clearSession("unauthenticated", null, "Email changed successfully. Sign in with your new email address.");
    return response.data;
  });

// Booking requests use the same authenticated session and refresh guard.
import { bookingApi } from "../services/booking.service.js";
export const bookingRequest = (operation, args, signal) => {
  if (!Object.hasOwn(bookingApi, operation)) throw new Error("Unsupported booking operation.");
  return runAuthenticatedRequest(token => bookingApi[operation](token, args, signal), true, signal);
};

// Notifications share the existing verified-account and session refresh guard.
import { notificationApi } from "../services/notification.service.js";
export const notificationRequest = (operation, args, signal) => {
  if (!Object.hasOwn(notificationApi, operation)) throw new Error("Unsupported notification operation.");
  return runAuthenticatedRequest(token => notificationApi[operation](token, args, signal), true, signal);
};

// Charging requests retain the existing account and refresh isolation guard.
import { chargingApi } from "../services/charging.service.js";
export const chargingRequest = (operation, args, signal) => {
  if (!Object.hasOwn(chargingApi, operation)) throw new Error("Unsupported charging operation.");
  return runAuthenticatedRequest(token => chargingApi[operation](token, args, signal), true, signal);
};
