import {
  loginUser,
  refreshUser,
  logoutUser,
  getUserProfile,
  getAuthError,
} from "../services/auth.service.js";

// Store access token only in application memory
let accessToken = null;

// Maintain current authentication state
let authState = {
  user: null,
  status: "loading",
  error: null,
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

// Save authenticated session in memory
const saveSession = (data) => {
  if (typeof data?.accessToken !== "string" || !data?.user?.id) {
    throw new Error("Invalid authentication response");
  }

  accessToken = data.accessToken;

  updateState({
    user: data.user,
    status: "authenticated",
    error: null,
  });

  return data.user;
};

// Remove authentication state from memory
const clearSession = (status = "unauthenticated", error = null) => {
  accessToken = null;

  updateState({
    user: null,
    status,
    error,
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
  return withAuthLock(async () => {
    await logoutUser();

    clearSession();
  });
};

// Fetch latest profile from backend
export const loadProfile = async () => {
  return withAuthLock(async () => {
    if (!accessToken) {
      throw new Error("Authentication required");
    }

    try {
      const response = await getUserProfile(accessToken);

      updateState({
        user: response.data.user,
        error: null,
      });

      return response.data.user;
    } catch (error) {
      if (error.response?.status === 401) {
        clearSession();
      }

      throw error;
    }
  });
};
