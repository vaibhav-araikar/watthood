import { useState } from "react";
import useProfilePhoto from "../../hooks/useProfilePhoto.js";
import useProfileSync from "../../hooks/useProfileSync.js";

import { useAccountUnsavedChangesGuard } from "../../hooks/useUnsavedChanges.js";

import { Link, NavLink, Outlet, useNavigate, useLocation } from "react-router";

import {
  Zap,
  ArrowLeft,
  UserRound,
  ShieldCheck,
  Smartphone,
  Bell,
  Settings,
  CarFront,
  House,
  BatteryCharging,
  ChevronDown,
  ChevronUp,
  LogOut,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";

import useAuth from "../../hooks/useAuth.js";

import { getAuthError } from "../../services/auth.service.js";

import ProfileAvatar from "./ProfileAvatar.jsx";

import UnsavedChangesDialog from "../ui/UnsavedChangesDialog.jsx";

import "./AccountLayout.css";

// Account settings navigation
const navigationItems = [
  {
    label: "My profile",
    path: "/account/profile",
    icon: UserRound,
    available: true,
  },
  {
    label: "Security",
    path: "/account/security",
    icon: ShieldCheck,
    available: true,
  },
  {
    label: "Active devices",
    path: "/account/devices",
    icon: Smartphone,
    available: true,
  },
  {
    label: "Notifications",
    path: "/account/notifications",
    icon: Bell,
    available: true,
  },
  {
    label: "Preferences",
    path: "/account/preferences",
    icon: Settings,
    available: true,
  },
  {
    label: "My Vehicles",
    path: "/account/vehicles",
    icon: CarFront,
    available: true,
  },
  {
    label: "Become a Host",
    path: "/account/host",
    icon: House,
    available: true,
  },
  {
    label: "My Chargers",
    path: "/account/chargers",
    icon: BatteryCharging,
    available: true,
  },
];

// Reusable account settings layout
const AccountLayout = () => {
  const { user, logout, loadProfile, loadProfilePhoto } = useAuth();

  const photo = useProfilePhoto(user, loadProfilePhoto);

  const profileSync = useProfileSync(user.id, loadProfile);

  // Manage unsaved changes across account settings pages
  const unsavedChangesGuard = useAccountUnsavedChangesGuard(user.id);

  const navigate = useNavigate();

  const { pathname } = useLocation();

  const [menuPath, setMenuPath] = useState(null);

  const activeItem = navigationItems.find((item) => item.path === pathname);

  const ActiveIcon = activeItem?.icon ?? Settings;

  const menuOpen = menuPath === pathname;

  const [loggingOut, setLoggingOut] = useState(false);

  const [error, setError] = useState("");

  // Logout authenticated user
  const handleLogout = async () => {
    setError("");
    setLoggingOut(true);

    try {
      await logout();

      navigate("/login", { replace: true });
    } catch (error) {
      setError(getAuthError(error));
    } finally {
      setLoggingOut(false);
    }
  };

  // Protect unsaved changes before signing out
  const handleLogoutRequest = () => {
    if (loggingOut) {
      return;
    }

    unsavedChangesGuard.requestLogout(handleLogout);
  };

  return (
    <div className="wh-account-layout">
      <header className="wh-account-header">
        <div className="wh-account-header-inner">
          <Link to="/" className="wh-account-brand">
            <div className="wh-account-brand-icon">
              <Zap size={22} fill="currentColor" />
            </div>

            <span>WattHood</span>
          </Link>

          <div className="wh-account-header-user">
            <span>{user.name}</span>

            <ProfileAvatar
              name={user.name}
              imageUrl={photo.imageUrl}
              size="small"
            />
          </div>
        </div>
      </header>

      <main className="wh-account-main">
        <Link to="/" className="wh-account-back">
          <ArrowLeft size={17} />
          Back to home
        </Link>

        <div className="wh-account-heading">
          <div className="wh-account-heading-row">
            <div>
              <h1>Account settings</h1>

              <p>Manage your personal information, security and preferences.</p>
            </div>

            <button
              type="button"
              className="wh-account-refresh"
              onClick={profileSync.refresh}
              disabled={profileSync.refreshing || loggingOut}
            >
              <RefreshCw
                size={16}
                className={profileSync.refreshing ? "wh-route-spinner" : ""}
              />

              {profileSync.refreshing ? "Refreshing..." : "Refresh profile"}
            </button>
          </div>

          {profileSync.error && (
            <p className="wh-account-sync-error" role="alert">
              {profileSync.error}
            </p>
          )}
        </div>

        <div className="wh-account-grid">
          <aside className="wh-account-sidebar">
            {/* Compact navigation for mobile and tablet */}
            <button
              type="button"
              className="wh-account-mobile-menu"
              aria-expanded={menuOpen}
              aria-controls="wh-account-menu-body"
              onClick={() => setMenuPath(menuOpen ? null : pathname)}
            >
              <ActiveIcon size={19} aria-hidden="true" />

              <span>{activeItem?.label ?? "Account menu"}</span>

              {menuOpen ? (
                <ChevronUp size={19} aria-hidden="true" />
              ) : (
                <ChevronDown size={19} aria-hidden="true" />
              )}
            </button>

            <div
              id="wh-account-menu-body"
              className={`wh-account-menu-body ${menuOpen ? "is-open" : ""}`}
            >
              <nav aria-label="Account settings">
                {navigationItems.map((item) => {
                  const Icon = item.icon;

                  if (!item.available) {
                    return (
                      <button
                        key={item.path}
                        type="button"
                        className="wh-account-nav-item"
                        disabled
                        title="Coming soon"
                      >
                        <Icon size={19} />

                        <span>{item.label}</span>
                      </button>
                    );
                  }

                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      onClick={() => setMenuPath(null)}
                      className={({ isActive }) =>
                        `wh-account-nav-item ${isActive ? "is-active" : ""}`
                      }
                    >
                      <Icon size={19} />

                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>

              <div className="wh-account-sidebar-divider" />

              <button
                type="button"
                className="wh-account-logout"
                onClick={handleLogoutRequest}
                disabled={loggingOut}
              >
                {loggingOut ? (
                  <LoaderCircle size={19} className="wh-route-spinner" />
                ) : (
                  <LogOut size={19} />
                )}

                <span>{loggingOut ? "Signing out..." : "Sign out"}</span>
              </button>

              {error && (
                <p className="wh-account-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          </aside>

          <section className="wh-account-content">
            <Outlet
              context={{
                photo,

                // Allow account pages to register unsaved changes
                registerUnsavedChanges:
                  unsavedChangesGuard.registerUnsavedChanges,
              }}
            />
          </section>
        </div>
      </main>

      {/* Confirm navigation or logout when unsaved changes exist */}
      <UnsavedChangesDialog
        open={unsavedChangesGuard.showConfirmation}
        isLogout={unsavedChangesGuard.isLogoutConfirmation}
        onStay={unsavedChangesGuard.stayOnPage}
        onDiscard={unsavedChangesGuard.discardChanges}
      />
    </div>
  );
};

export default AccountLayout;
