import { useEffect, useState } from "react";

import {
  getProfileError,
} from "../services/profile.service.js";

// Synchronize account information with backend
const useProfileSync = (userId, loadProfile) => {
  const [refreshAttempt, setRefreshAttempt] = useState(0);

  const [refreshing, setRefreshing] = useState(true);

  const [error, setError] = useState("");

  // Retrieve latest profile when account settings opens
  useEffect(() => {
    if (!userId) {
      setRefreshing(false);

      return;
    }

    let active = true;

    const synchronizeProfile = async () => {
      setRefreshing(true);
      setError("");

      try {
        await loadProfile();
      } catch (error) {
        const message = await getProfileError(error);

        if (active) {
          setError(message);
        }
      } finally {
        if (active) {
          setRefreshing(false);
        }
      }
    };

    void synchronizeProfile();

    return () => {
      active = false;
    };
  }, [userId, loadProfile, refreshAttempt]);

  // Manually refresh current profile
  const refresh = () => {
    if (refreshing) {
      return;
    }

    setRefreshing(true);

    setRefreshAttempt((value) => value + 1);
  };

  return {
    refreshing,
    error,
    refresh,
  };
};

export default useProfileSync;
