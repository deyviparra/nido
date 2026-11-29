import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import App from "./App";
import { DemoBanner } from "./DemoBanner";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DemoBanner />
    <App />
  </StrictMode>,
);
