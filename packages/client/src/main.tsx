import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./brand.css";
import { applyLayout } from "./device";
import { launcher } from "./launcher";

applyLayout("auto");
// The player's saved layout choice (auto, phone, tablet, desktop) from the launcher settings.
void launcher.settings().then((settings) => applyLayout(settings.game.layout));

// Installable app: a small service worker that only caches the app shell.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
}

// Asked to turn the phone sideways while a game is on (CSS shows it only on upright phones).
const rotate = document.createElement("div");
rotate.className = "sw-rotate";
rotate.setAttribute("role", "alert");
rotate.innerHTML = '<div><span aria-hidden="true">⟳</span><b>Turn your phone sideways</b><small>Spellwake plays in landscape.</small></div>';
document.body.appendChild(rotate);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
