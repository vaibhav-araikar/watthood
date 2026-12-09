import { QueryClient } from "@tanstack/react-query";

// Create an independent query cache
export const createQueryClient = () => {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30 * 1000,
        retry: 1,
        refetchOnWindowFocus: false,
      },

      mutations: {
        retry: false,
      },
    },
  });
};

// Shared query client for public application data
const queryClient = createQueryClient();

export default queryClient;
