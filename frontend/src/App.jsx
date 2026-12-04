import AppRoutes from "./routes/AppRoutes.jsx";

import AuthProvider from "./context/AuthProvider.jsx";

const App = () => {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
};

export default App;
