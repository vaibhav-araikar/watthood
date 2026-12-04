import { Routes, Route } from "react-router";
import AuthTestPage from "../pages/AuthTestPage.jsx";
import FoundationPage from "../pages/FoundationPage";
import NotFoundPage from "../pages/NotFoundPage";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import LoginPage from "../pages/auth/LoginPage.jsx";
import RegisterPage from "../pages/auth/RegisterPage.jsx";
import VerifyPage from "../pages/auth/VerifyPage.jsx";
import AuthPlaceholderPage from "../pages/auth/AuthPlaceholderPage.jsx";

const AppRoutes = () => {
  return (
    <Routes>
      {/* Development authentication testing route */}
      {import.meta.env.DEV && <Route path="/auth-test" element={<AuthTestPage />} />}
      <Route path="/" element={<FoundationPage />} />
      <Route element={<AuthLayout />}>
        {/* Login page */}
        <Route path="/login" element={<LoginPage />} />
        {/* Registration page */}
        <Route path="/register" element={<RegisterPage />} />
        {/* Account verification page */}
        <Route path="/verify" element={<VerifyPage />} />
        {/* Forgot password page */}
        <Route path="/forgot-password" element={<AuthPlaceholderPage title="Forgot password?" />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
};
export default AppRoutes;
