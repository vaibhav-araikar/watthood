import './whPageRecovery.css';
import './whPageRecovery.mjs';
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { RouterProvider } from "react-router/dom";
import { QueryClientProvider } from "@tanstack/react-query";

import router from "./routes/AppRoutes.jsx";
import queryClient from "./config/queryClient";

import "./styles/global.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
