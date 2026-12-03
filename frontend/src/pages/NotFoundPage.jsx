import { useNavigate } from "react-router";
import Button from "../components/ui/Button";

const NotFoundPage = () => {
  const navigate = useNavigate();

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-5">
      <h1 className="text-7xl font-extrabold text-primary">404</h1>

      <h2 className="text-2xl font-bold mt-4">Page Not Found</h2>

      <p className="text-text-secondary mt-3 mb-6 text-center">
        The page you are looking for does not exist.
      </p>

      <Button onClick={() => navigate("/")}>Back to Home</Button>
    </main>
  );
};

export default NotFoundPage;
