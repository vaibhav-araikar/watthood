import { CheckCircle2 } from "lucide-react";

import "./AuthSuccessNotice.css";

// Display successful authentication-related operations
const AuthSuccessNotice = ({ message }) => {
  if (!message) {
    return null;
  }

  return (
    <div
      className="wh-auth-success-notice"
      role="status"
    >
      <CheckCircle2 size={21} />

      <span>{message}</span>
    </div>
  );
};

export default AuthSuccessNotice;
