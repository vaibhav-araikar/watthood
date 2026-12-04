import { useState } from "react";

import useAuth from "../hooks/useAuth.js";

import { getAuthError } from "../services/auth.service.js";

const AuthTestPage = () => {
  const {
    user,
    status,
    error,
    login,
    logout,
    restoreSession,
    loadProfile,
    isLoading,
    isAuthenticated,
  } = useAuth();

  const [identifier, setIdentifier] = useState("");

  const [password, setPassword] = useState("");

  const [message, setMessage] = useState("");

  const [busy, setBusy] = useState(false);

  // Execute authentication test operation
  const runAction = async (action, successMessage) => {
    setBusy(true);
    setMessage("");

    try {
      await action();

      setMessage(successMessage);
    } catch (error) {
      setMessage(getAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  // Handle test login
  const handleLogin = async (event) => {
    event.preventDefault();

    await runAction(async () => {
      try {
        await login({
          identifier,
          password,
        });
      } finally {
        setPassword("");
      }
    }, "Login successful");
  };

  return (
    <main className="min-h-screen bg-[#080D0B] text-white flex items-center justify-center p-5">
      <section className="w-full max-w-md bg-[#14221B] border border-[#2B4034] rounded-2xl p-6 space-y-5">
        <h1 className="text-2xl font-bold text-[#38E88A]">WattHood</h1>

        <p className="text-[#A0B3A8]">Development Authentication Test</p>

        <div className="bg-[#203229] rounded-xl p-4">
          <p>Status: {status}</p>

          <p>Authenticated: {String(isAuthenticated)}</p>

          {user && (
            <>
              <p>Name: {user.name}</p>
              <p>Email: {user.email}</p>
              <p>Role: {user.role}</p>

              <p>Email verified: {String(user.emailVerified)}</p>

              <p>Mobile verified: {String(user.phoneVerified)}</p>
            </>
          )}
        </div>

        {isLoading && <p>Restoring authentication...</p>}

        {!isLoading && !isAuthenticated && (
          <form onSubmit={handleLogin} className="space-y-3">
            <input
              type="text"
              placeholder="Email or mobile number"
              aria-label="Email or mobile number"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
              className="w-full bg-[#19271F] border border-[#2B4034] rounded-[10px] p-3"
            />

            <input
              type="password"
              placeholder="Password"
              aria-label="Password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              className="w-full bg-[#19271F] border border-[#2B4034] rounded-[10px] p-3"
            />

            <button
              type="submit"
              disabled={busy}
              className="w-full bg-[#38E88A] hover:bg-[#24C875] text-[#080D0B] font-semibold rounded-[10px] p-3 disabled:opacity-50"
            >
              {busy ? "Processing..." : "Test Login"}
            </button>
          </form>
        )}

        {isAuthenticated && (
          <div className="space-y-3">
            <button
              disabled={busy}
              onClick={() =>
                runAction(loadProfile, "Profile fetched successfully")
              }
              className="w-full bg-[#38E88A] text-[#080D0B] rounded-[10px] p-3 disabled:opacity-50"
            >
              Fetch Profile
            </button>

            <button
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const restoredUser = await restoreSession();

                  if (!restoredUser) {
                    throw new Error("Session could not be refreshed");
                  }
                }, "Session refreshed successfully")
              }
              className="w-full bg-[#203229] rounded-[10px] p-3 disabled:opacity-50"
            >
              Refresh Session
            </button>

            <button
              disabled={busy}
              onClick={() => runAction(logout, "Logout successful")}
              className="w-full border border-red-400 text-red-400 rounded-[10px] p-3 disabled:opacity-50"
            >
              Logout
            </button>
          </div>
        )}

        <p role="status" className="text-sm text-[#A0B3A8]">
          {message || error}
        </p>
      </section>
    </main>
  );
};

export default AuthTestPage;
