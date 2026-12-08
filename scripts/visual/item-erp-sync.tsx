import { createRoot } from "react-dom/client";
import { ItemOperationalPage } from "../../src/runtime/modules/ItemOperationalPage";
import { FeedbackProvider } from "../../src/ui/feedback/FeedbackProvider";
import { UnsavedChangesBoundary } from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";

createRoot(document.getElementById("root")!).render(
  <FeedbackProvider><UnsavedChangesBoundary>
    <main style={{maxWidth:"1440px",margin:"auto",padding:"12px"}}>
      <ItemOperationalPage canViewCost canViewErpCost canAdminSync />
    </main>
  </UnsavedChangesBoundary></FeedbackProvider>,
);
