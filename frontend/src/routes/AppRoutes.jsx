import { lazy, Suspense } from "react";

import {
  Outlet,
  createBrowserRouter,
  createRoutesFromElements,
  Route,
  Navigate,
} from "react-router";

import SearchSession from "../context/SearchSession.jsx";
import App from "../App.jsx";

import AuthTestPage from "../pages/AuthTestPage.jsx";
import FoundationPage from "../pages/FoundationPage";
import NotFoundPage from "../pages/NotFoundPage";

import AuthLayout from "../components/auth/AuthLayout.jsx";

import ProtectedRoute from "./ProtectedRoute.jsx";

import AccountLayout from "../components/account/AccountLayout.jsx";

const SecurityPage = lazyRoute(
  () => import("../pages/account/SecurityPage.jsx"),
);

const DevicesPage = lazyRoute(() => import("../pages/account/DevicesPage.jsx"));

const LoginPage = lazyRoute(() => import("../pages/auth/LoginPage.jsx"));

const RegisterPage = lazyRoute(() => import("../pages/auth/RegisterPage.jsx"));

const VerifyPage = lazyRoute(() => import("../pages/auth/VerifyPage.jsx"));

const ForgotPasswordPage = lazyRoute(
  () => import("../pages/auth/ForgotPasswordPage.jsx"),
);

const ResetPasswordPage = lazyRoute(
  () => import("../pages/auth/ResetPasswordPage.jsx"),
);

const ProfilePage = lazyRoute(() => import("../pages/account/ProfilePage.jsx"));

const NotificationPreferencesRoute = lazyRoute(
  () => import("../pages/account/NotificationPreferencesRoute.jsx"),
);

const AccountPreferencesRoute = lazyRoute(
  () => import("../pages/account/AccountPreferencesRoute.jsx"),
);

// Lazy load vehicle management page
const VehiclesPage = lazyRoute(
  () => import("../pages/vehicles/VehiclesPage.jsx"),
);

// Lazy load host onboarding page
const HostOnboardingPage = lazyRoute(
  () => import("../pages/hosts/HostOnboardingPage.jsx"),
);

// Lazy load charger management page
const ChargersPage = lazyRoute(
  () => import("../pages/chargers/ChargersPage.jsx"),
);

const DiscoveryPage = lazyRoute(() => import("../pages/discovery/DiscoveryPage.jsx"));

const NotificationCenterPage = lazyRoute(() => import("../pages/notifications/NotificationCenterPage.jsx"));

const HostChargingPage = lazyRoute(() => import("../pages/charging/HostChargingPage.jsx"));
const DriverChargingPage = lazyRoute(() => import("../pages/charging/DriverChargingPage.jsx"));
const BookingDetailsPage = lazyRoute(() => import("../pages/bookings/BookingDetailsPage.jsx"));

const HostBookingsPage = lazyRoute(() => import("../pages/bookings/HostBookingsPage.jsx"));

const MyBookingsPage = lazyRoute(() => import("../pages/bookings/MyBookingsPage.jsx"));

const DriverBookingPage = lazyRoute(() => import("../pages/bookings/DriverBookingPage.jsx"));

// Create the application data router once
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<App />}>
      {/* Development authentication testing route */}
      {import.meta.env.DEV && (
        <Route path="/auth-test" element={<AuthTestPage />} />
      )}

      <Route path="/" element={<FoundationPage />} />

      <Route element={<AuthLayout />}>
        {/* Login page */}
        <Route path="/login" element={<LoginPage />} />

        {/* Registration page */}
        <Route path="/register" element={<RegisterPage />} />

        {/* Account verification page */}
        <Route path="/verify" element={<VerifyPage />} />
      </Route>

      {/* Forgot password page */}
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />

      {/* Reset password page */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* Protected account settings routes */}
      <Route element={<ProtectedRoute />}>
        <Route element={<SearchSession><Outlet /></SearchSession>}>
          <Route path="/discover" element={<DiscoveryPage />} />
          <Route path="/book/:chargerId" element={<DriverBookingPage />} />
        </Route>
        <Route path="/notifications" element={<NotificationCenterPage />} />
        <Route path="/host/bookings/:bookingId/charging" element={<HostChargingPage />} />
        <Route path="/host/bookings" element={<HostBookingsPage />} />
        <Route path="/bookings" element={<MyBookingsPage />} />
        <Route path="/bookings/:bookingId/charging" element={<DriverChargingPage />} />
        <Route path="/bookings/:bookingId" element={<BookingDetailsPage />} />
        <Route path="/account" element={<AccountLayout />}>
          <Route index element={<Navigate to="profile" replace />} />

          <Route path="profile" element={<ProfilePage />} />

          <Route path="security" element={<SecurityPage />} />

          <Route path="devices" element={<DevicesPage />} />

          {/* Notification preferences page */}
          <Route
            path="notifications"
            element={<NotificationPreferencesRoute />}
          />

          {/* Account preferences page */}
          <Route path="preferences" element={<AccountPreferencesRoute />} />

          {/* Vehicle management page */}
          <Route path="vehicles" element={<VehiclesPage />} />

          {/* Host onboarding page */}
          <Route path="host" element={<HostOnboardingPage />} />

          {/* Manage registered EV charging equipment */}
          <Route path="chargers" element={<ChargersPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Route>,
  ),
);

export default router;

// Load route modules only when required
function lazyRoute(loadPage) {
  const Page = lazy(loadPage);

  return function LazyRoutePage(props) {
    return (
      <Suspense
        fallback={
          <main className="wh-route-state" role="status" aria-live="polite">
            <h2>Loading WattHood</h2>

            <p>Getting your page ready...</p>
          </main>
        }
      >
        <Page {...props} />
      </Suspense>
    );
  };
}
