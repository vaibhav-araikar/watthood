import { Link } from "react-router";
import { Construction } from "lucide-react";
import "../../components/auth/AuthFields.css";

// Temporary page for upcoming authentication screens
const AuthPlaceholderPage = ({ title }) => (
  <div className="wh-auth-success">
    <Construction size={44} />
    <h2>{title}</h2>
    <p>This feature is currently under development.</p>
    <Link to="/" className="wh-auth-button">Back to home</Link>
  </div>
);
export default AuthPlaceholderPage;
