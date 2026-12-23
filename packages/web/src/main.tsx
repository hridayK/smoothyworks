import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "@xyflow/react/style.css";
import { App } from "./App.tsx";
import { startTheme } from "./theme/themes.ts";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

startTheme();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
