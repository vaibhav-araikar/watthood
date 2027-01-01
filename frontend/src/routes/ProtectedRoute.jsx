import { useState } from "react";

import { Navigate, Outlet, useLocation } from "react-router";

import { LoaderCircle, ShieldAlert } from "lucide-react";

import { fromProtectedPage } from "../utils/discoveryReturn.js";
import useAuth from "../hooks/useAuth.js";

import SessionQueryProvider from "../context/SessionQueryProvider.jsx";

import "./ProtectedRoute.css";

// Protect authenticated application routes
const ProtectedRoute = ({ verifiedOnly = true }) => {
  const {
    user,
    status,
    sessionGeneration,
    isLoading,
    isAuthenticated,
    isVerified,
    error,
    restoreSession,
  } = useAuth();

  const { pathname } = useLocation();
  const [retrying, setRetrying] = useState(false);

  // Retry authentication session restoration
  const handleRetry = async () => {
    setRetrying(true);

    try {
      await restoreSession();
    } finally {
      setRetrying(false);
    }
  };

  // Wait for authentication session restoration
  if (isLoading || retrying) {
    return (
      <main className="wh-route-state" role="status">
        <LoaderCircle className="wh-route-spinner" size={36} />

        <h2>Restoring your session</h2>

        <p>Getting your WattHood account ready...</p>
      </main>
    );
  }

  // Handle session restoration errors
  if (status === "error") {
    return (
      <main className="wh-route-state">
        <ShieldAlert size={40} />

        <h2>Unable to restore your session</h2>

        <p role="alert">
          {error || "Please check your connection and try again."}
        </p>

        <button type="button" className="wh-route-retry" onClick={handleRetry}>
          Try again
        </button>
      </main>
    );
  }

  // Redirect unauthenticated users
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={fromProtectedPage(pathname)} />;
  }

  // Redirect users with unverified email
  if (verifiedOnly && !isVerified) {
    return <Navigate to="/verify" replace state={fromProtectedPage(pathname)} />;
  }

  // Isolate protected components between authentication sessions
  const sessionKey = `${user.id}:${sessionGeneration}`;

  // Render protected child routes
  return (
    <SessionQueryProvider key={sessionKey}>
      <Outlet />
    </SessionQueryProvider>
  );
};

export default ProtectedRoute;
