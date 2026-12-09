import { Outlet } from "react-router";

import AuthProvider from "./context/AuthProvider.jsx";

const App = () => {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
};

export default App;
