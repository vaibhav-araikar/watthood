// In-memory Vite substitutions for verify-auth-return only. The real client
// renders the account pages, session provider, guard and discovery page.
export const fixture = {
  "main.jsx": `
    import { createRoot } from "react-dom/client";
    import { BrowserRouter, Routes, Route } from "react-router";
    import AuthProvider from "./context/AuthProvider.jsx";
    import AuthLayout from "./components/auth/AuthLayout.jsx";
    import ProtectedRoute from "./routes/ProtectedRoute.jsx";
    import LoginPage from "./pages/auth/LoginPage.jsx";
    import RegisterPage from "./pages/auth/RegisterPage.jsx";
    import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage.jsx";
    import VerifyPage from "./pages/auth/VerifyPage.jsx";
    import DiscoveryPage from "./pages/discovery/DiscoveryPage.jsx";
    import "./styles/global.css";

    createRoot(document.getElementById("root")).render(
      <BrowserRouter><AuthProvider><Routes>
        <Route path="/" element={<main id="home">Home</main>}/>
        <Route element={<AuthLayout/>}>
          <Route path="/login" element={<LoginPage/>}/>
          <Route path="/register" element={<RegisterPage/>}/>
          <Route path="/verify" element={<VerifyPage/>}/>
        </Route>
        <Route path="/forgot-password" element={<ForgotPasswordPage/>}/>
        <Route element={<ProtectedRoute/>}>
          <Route path="/discover" element={<DiscoveryPage/>}/>
        </Route>
      </Routes></AuthProvider></BrowserRouter>
    );
  `,
  "utils/googleMaps.js": `
    export const loadGoogleMaps = async () => {
      window.whAuthLab.unexpected = true;
      throw Error("Maps disabled");
    };
  `,
  "services/api.js": `
    const lab = window.whAuthLab = { calls: [], verified: false, unexpected: false };
    let signedIn = false, sent = false;
    const success = data => ({data:{success:true, data}});
    const refuse = status => {
      throw Object.assign(Error("Test request refused"), {response:{status}});
    };
    const unexpected = () => { lab.unexpected = true; return refuse(400); };
    function session() {
      if (!signedIn) return refuse(401);
      return success({
        accessToken:"fixture." + btoa(JSON.stringify({sid:"local-only"})) + ".sample",
        user:{id:"a".repeat(24),email:"member@example.test",emailVerified:lab.verified}
      });
    }
    export default {
      async post(path, body) {
        lab.calls.push(path);
        switch (path) {
          case "/auth/refresh": return session();
          case "/auth/register":
            if (Object.keys(body).sort().join() !== "email,name,password,phone") return unexpected();
            return success({});
          case "/auth/login":
            if (Object.keys(body).sort().join() !== "identifier,password") return unexpected();
            signedIn = true;
            return session();
          case "/auth/otp/request":
            if (!signedIn || body.channel !== "email" || sent) return unexpected();
            sent = true;
            return success({challengeId:"sample",expiresAt:new Date(Date.now()+300000).toISOString()});
          case "/auth/otp/verify":
            if (!sent || body.challengeId !== "sample" || body.channel !== "email") return unexpected();
            if (body.otp !== "246810") return refuse(400);
            lab.verified = true;
            sent = false;
            return success({});
          default: return unexpected();
        }
      },
      async get(path) {
        if (!lab.verified || !signedIn || path !== "/auth/account-preferences") return unexpected();
        return success({preferences:{appearance:{reducedMotion:"system"},
          regional:{timeZone:"Asia/Kolkata"},charging:{distanceUnit:"km",searchRadiusKm:10}}});
      }
    };
  `,
};
