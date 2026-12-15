import { Link } from "react-router";

import {
  Settings,
  ArrowRight,
  ShieldCheck,
  LoaderCircle,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import NotificationBell from "../notifications/NotificationBell.jsx";

import ProfileAvatar from "./ProfileAvatar.jsx";

import "./FoundationAccountNav.css";

// Display account navigation on the development home page
const FoundationAccountNav = () => {
  const {
    user,
    status,
    isLoading,
    isAuthenticated,
    isVerified,
  } = useAuth();

  if (isLoading) {
    return (
      <div className="wh-foundation-account" role="status">
        <LoaderCircle
          size={20}
          className="wh-route-spinner"
        />

        Restoring your session...
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="wh-foundation-account">
        <p>Unable to restore your session.</p>

        <Link
          to="/account/profile"
          className="wh-foundation-account-link"
        >
          Retry session
        </Link>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="wh-foundation-account">
        <h3>Welcome to WattHood</h3>

        <p>Sign in or create your account to get started.</p>

        <div className="wh-foundation-account-actions">
          <Link
            to="/login"
            className="wh-foundation-account-link"
          >
            Sign in
            <ArrowRight size={17} />
          </Link>

          <Link
            to="/register"
            className="wh-foundation-account-secondary"
          >
            Create account
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="wh-foundation-account">
      <div className="wh-foundation-account-user">
        <div>
          <h3>Welcome, {user.name}</h3>

          {isVerified ? (
            <span className="wh-foundation-account-verified">
              <ShieldCheck size={15} />
              Email verified
            </span>
          ) : (
            <p>Email verification pending</p>
          )}
        </div>

        <ProfileAvatar
          name={user.name}
          size="medium"
        />
      </div>

      {isVerified && <NotificationBell />}

      {isVerified && user.role === "verified_host" && (
        <Link to="/host/bookings" className="wh-foundation-account-link">
          Manage bookings <ArrowRight size={17} />
        </Link>
      )}

      {isVerified && (
        <Link to="/bookings" className="wh-foundation-account-link">
          My bookings <ArrowRight size={17} />
        </Link>
      )}

      {isVerified && (
        <Link to="/discover" className="wh-foundation-account-link">
          Find chargers <ArrowRight size={17} />
        </Link>
      )}

      <Link
        to={isVerified ? "/account/profile" : "/verify"}
        className="wh-foundation-account-link"
      >
        {isVerified ? (
          <Settings size={18} />
        ) : (
          <ShieldCheck size={18} />
        )}

        {isVerified
          ? "Account settings"
          : "Verify your email"}

        <ArrowRight size={17} />
      </Link>
    </div>
  );
};

export default FoundationAccountNav;
