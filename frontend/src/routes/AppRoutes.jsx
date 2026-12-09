import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
  Navigate,
} from "react-router";

import App from "../App.jsx";

import AuthTestPage from "../pages/AuthTestPage.jsx";
import FoundationPage from "../pages/FoundationPage";
import NotFoundPage from "../pages/NotFoundPage";
import SecurityPage from "../pages/account/SecurityPage.jsx";
import DevicesPage from "../pages/account/DevicesPage.jsx";

import AuthLayout from "../components/auth/AuthLayout.jsx";

import LoginPage from "../pages/auth/LoginPage.jsx";
import RegisterPage from "../pages/auth/RegisterPage.jsx";
import VerifyPage from "../pages/auth/VerifyPage.jsx";

import ForgotPasswordPage from "../pages/auth/ForgotPasswordPage.jsx";
import ResetPasswordPage from "../pages/auth/ResetPasswordPage.jsx";

import ProtectedRoute from "./ProtectedRoute.jsx";

import AccountLayout from "../components/account/AccountLayout.jsx";

import ProfilePage from "../pages/account/ProfilePage.jsx";

import NotificationPreferencesRoute from "../pages/account/NotificationPreferencesRoute.jsx";

import AccountPreferencesRoute from "../pages/account/AccountPreferencesRoute.jsx";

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
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Route>,
  ),
);

export default router;
