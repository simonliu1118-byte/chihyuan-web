import { createRoot } from "react-dom/client";
import { ItemsModulePage } from "../../src/runtime/modules/ItemsModulePage";
import { ModuleSettingsButton } from "../../src/runtime/modules/ModuleSettingsPanel";
import { FeedbackProvider } from "../../src/ui/feedback/FeedbackProvider";
import { UnsavedChangesBoundary } from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
// The glob is hoisted above the imports; leave out the two sheets whose order matters (mobile after overlay, as in main.tsx).
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css","!../../src/ui/overlays/**","!../../src/ui/mobile/**"],{eager:true});

createRoot(document.getElementById("root")!).render(
  <FeedbackProvider><UnsavedChangesBoundary>
    <div className="cy-shell-workspace" style={{maxWidth:"1440px",margin:"auto"}}>
      <header className="cy-shell-topbar"><h1 className="cy-shell-topbar-title">商品</h1>
        <div className="cy-shell-page-tools"><ModuleSettingsButton role="SUPER_ADMIN" label="商品" only={["item_platform","item_margin"]} /></div></header>
      <main className="cy-shell-main"><ItemsModulePage route="items" canItems canDefects canViewCustomers canViewCost canViewErpCost canAdminSync canViewSuppliers /></main>
    </div>
  </UnsavedChangesBoundary></FeedbackProvider>,
);
