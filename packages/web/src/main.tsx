import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "@xyflow/react/style.css";
import { App } from "./App.tsx";
import { startTheme } from "./theme/themes.ts";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

const queries = new QueryClient({
  defaultOptions: { queries: { retry: false, networkMode: "always" } },
});

startTheme();
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
