import { useEffect, useSyncExternalStore } from "react";

import AuthContext from "./AuthContext.js";

import {
  subscribe,
  getSnapshot,
  login,
  logout,
  restoreSession,
  loadProfile,
  updateProfile,
  uploadProfilePhoto,
  loadProfilePhoto,
  removeProfilePhoto,
  changePassword,
  loadDeviceSessions,
  signOutDevice,
  signOutOtherDevices,
  loadNotificationPreferences,
  saveNotificationPreferences,
  restoreNotificationDefaults,
} from "../utils/authStore.js";

// Provide authentication state throughout application
const AuthProvider = ({ children }) => {
  const authState = useSyncExternalStore(subscribe, getSnapshot);

  // Restore login session when application starts
  useEffect(() => {
    if (getSnapshot().status === "loading") {
      void restoreSession();
    }
  }, []);

  const value = {
    user: authState.user,

    status: authState.status,

    error: authState.error,

    notice: authState.notice,

    isLoading: authState.status === "loading",

    isAuthenticated: authState.status === "authenticated",

    isVerified: Boolean(authState.user?.emailVerified),

    login,

    logout,

    restoreSession,

    loadProfile,

    updateProfile,

    uploadProfilePhoto,

    loadProfilePhoto,

    removeProfilePhoto,

    changePassword,

    loadDeviceSessions,

    signOutDevice,

    signOutOtherDevices,

    // Notification preference management
    loadNotificationPreferences,

    saveNotificationPreferences,

    restoreNotificationDefaults,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export default AuthProvider;
