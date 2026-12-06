import React from "react";
import ReactDOM from "react-dom/client";
import App, { ErrorBoundary } from "./App.jsx";
import "./styles.css";

const rootElement = document.getElementById("root");

try {
  if (!rootElement) {
    throw new Error('The HTML page is missing the "#root" mount element.');
  }

  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
} catch (error) {
  console.error("Syntaxa failed to mount:", error);
  const message = error && (error.stack || error.message) ? (error.stack || error.message) : String(error);
  rootElement?.replaceChildren();
  if (rootElement) {
    const panel = document.createElement("main");
    panel.style.cssText = "min-height:100vh;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:32px;box-sizing:border-box;background:#F7F4EE;color:#2B2824;font-family:Segoe UI,Arial,sans-serif";
    const heading = document.createElement("h1");
    heading.textContent = "Syntaxa could not start";
    const detail = document.createElement("pre");
    detail.textContent = message;
    detail.style.cssText = "max-width:900px;white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;border:1px solid #DCA99A;border-radius:12px;background:#FFF4F0;color:#702E1D;font:12px/1.5 Consolas,monospace";
    panel.append(heading, detail);
    rootElement.append(panel);
  }
}
