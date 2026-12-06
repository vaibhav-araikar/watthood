import { useQuery } from "@tanstack/react-query";
import FoundationAccountNav from "../components/account/FoundationAccountNav.jsx";
import {
  Zap,
  Server,
  Database,
  RefreshCw,
  CheckCircle,
  AlertCircle,
} from "lucide-react";

import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Loader from "../components/ui/Loader";

import { getBackendHealth } from "../services/health.service";

const FoundationPage = () => {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["backend-health"],
    queryFn: getBackendHealth,
    staleTime: 0,
  });

  const isConnected =
    !isError && data?.success === true && data?.database === "connected";

  return (
    <main className="min-h-screen px-5 py-12">
      <div className="max-w-3xl mx-auto">
        {/* WattHood branding */}
        <div className="flex items-center gap-3 mb-8">
          <div className="bg-primary/10 p-3 rounded-card">
            <Zap size={32} className="text-primary" />
          </div>

          <div>
            <h1 className="text-3xl font-extrabold text-primary">WattHood</h1>

            <p className="text-sm text-text-secondary">
              Power Together. Drive Further.
            </p>
          </div>
        </div>

        <div className="mb-8">
          <h2 className="text-2xl font-bold mb-2">Development Foundation</h2>

          <p className="text-text-secondary">
            Frontend setup and system connectivity.
          </p>
        </div>

        {/* System status */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold mb-2">Development Foundation</h2>

          <p className="text-text-secondary">
            Frontend setup and system connectivity.
          </p>
        </div>

        {/* Account navigation */}
        <FoundationAccountNav />

        {/* System status */}
        <Card className="mb-5"></Card>
        <Card className="mb-5">
          <div className="flex items-center gap-3 mb-5">
            <Server className="text-primary" />

            <h3 className="font-bold">System Status</h3>
          </div>

          {isPending ? (
            <Loader message="Connecting to backend..." />
          ) : isConnected ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle size={20} className="text-primary" />

                <span>Backend connected successfully</span>
              </div>

              <div className="flex items-center gap-3">
                <Database size={20} className="text-primary" />

                <span>MongoDB Atlas connected</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-red-400">
              <AlertCircle size={20} />

              <span>Unable to connect to backend.</span>
            </div>
          )}

          <Button
            variant="outline"
            className="mt-6"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw size={16} className={isFetching ? "animate-spin" : ""} />
            Refresh Status
          </Button>
        </Card>

        {/* Reusable component testing */}
        <Card>
          <h3 className="font-bold mb-5">Electric Forest Design System</h3>

          <Input label="Location" placeholder="Enter your location" />

          <div className="flex flex-wrap gap-3 mt-5">
            <Button>Primary Button</Button>

            <Button variant="secondary">Secondary Button</Button>

            <Button variant="outline">Outline Button</Button>
          </div>
        </Card>

        <p className="mt-8 text-center text-xs text-text-secondary">
          WattHood • Development Environment
        </p>
      </div>
    </main>
  );
};

export default FoundationPage;
