import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  QueryClientProvider,
} from "@tanstack/react-query";

import {
  createQueryClient,
} from "../config/queryClient.js";

// Provide an independent query cache for each authenticated session
const SessionQueryProvider = ({ children }) => {
  // Create the private query client only once per mounted session
  const [sessionQueryClient] = useState(
    createQueryClient,
  );

  const mounted = useRef(false);

  // Release private cached data when the session provider unmounts
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;

      // Avoid clearing the active cache during StrictMode effect replay
      queueMicrotask(() => {
        if (!mounted.current) {
          sessionQueryClient.clear();
        }
      });
    };
  }, [sessionQueryClient]);

  return (
    <QueryClientProvider client={sessionQueryClient}>
      {children}
    </QueryClientProvider>
  );
};

export default SessionQueryProvider;
