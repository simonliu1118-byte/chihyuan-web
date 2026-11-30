import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import SsoPortal from "./auth/SsoPortal";
import { applyStoredTheme } from "./ui/foundation/ThemeToggle";
import { installTextAutosize } from "./ui/foundation/text-autosize";
import { installInstantTooltips } from "./ui/feedback/instant-tooltip";
import "./app.css";
import "./auth/auth.css";
import "./identity/identity.css";
import "./ui/forms.css";
import "./ui/data/data-view.css";
import "./ui/pickers/entity-picker.css";
import "./ui/overlays/overlay.css";
import "./ui/mobile/mobile.css";
import "./ui/feedback/toast.css";
import "./ui/related/related-record-panel.css";

applyStoredTheme();
installTextAutosize();
installInstantTooltips();

const root = document.getElementById("root");

if (!root) {
  throw new Error("Missing #root element");
}

createRoot(root).render(
  <StrictMode>
    {window.location.pathname === "/sso" ? <SsoPortal /> : <App />}
  </StrictMode>,
);
