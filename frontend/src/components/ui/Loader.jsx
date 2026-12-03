import { LoaderCircle } from "lucide-react";

const Loader = ({ message = "Loading..." }) => {
  return (
    <div role="status" className="flex items-center justify-center gap-3">
      <LoaderCircle
        size={22}
        className="animate-spin text-primary"
        aria-hidden="true"
      />

      <span className="text-sm text-text-secondary">{message}</span>
    </div>
  );
};

export default Loader;
