import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import QuickCapture from "./components/shell/QuickCapture";

// The desktop app opens this same bundle in a second, tiny window with ?capture=1.
const isCapture = new URLSearchParams(window.location.search).has("capture");

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isCapture ? <QuickCapture /> : <App />}</StrictMode>,
);
