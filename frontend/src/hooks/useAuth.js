import { useContext } from "react";

import AuthContext from "../context/AuthContext.js";

// Access global authentication context
const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
};

export default useAuth;
