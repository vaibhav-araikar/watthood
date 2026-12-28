import { Outlet } from "react-router";

import AuthProvider from "./context/AuthProvider.jsx";

import {CallProvider} from "./pages/charging/CallProvider.jsx";

const App = () => {
  return (
    <AuthProvider>
      {import.meta.env.DEV && import.meta.env.VITE_BOOKING_CONTACT==='true'
        ? <CallProvider><Outlet /></CallProvider> : <Outlet />}
    </AuthProvider>
  );
};

export default App;
