import { createRoot } from "react-dom/client";
import { ItemOperationalPage } from "../../src/runtime/modules/ItemOperationalPage";
import { ModuleSettingsButton } from "../../src/runtime/modules/ModuleSettingsPanel";
import { FeedbackProvider } from "../../src/ui/feedback/FeedbackProvider";
import { UnsavedChangesBoundary } from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});

createRoot(document.getElementById("root")!).render(
  <FeedbackProvider><UnsavedChangesBoundary>
    <main style={{maxWidth:"1440px",margin:"auto",padding:"12px"}}>
      <ModuleSettingsButton role="SUPER_ADMIN" label="商品" only={["item_erp_sync","item_platform","item_margin"]} />
      <ItemOperationalPage canViewCost canViewErpCost canAdminSync />
    </main>
  </UnsavedChangesBoundary></FeedbackProvider>,
);
