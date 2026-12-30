import {createRoot} from "react-dom/client";
import type {CyWebModuleCode} from "../../shared/modules";
import {NotificationBell} from "../../src/runtime/modules/NotificationBell";
import {SalesOrderPage} from "../../src/runtime/modules/sales/SalesOrderPage";
import {SalesOrderSettingsButton} from "../../src/runtime/modules/sales/SalesOrderSettings";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css","!../../src/ui/overlays/*.css","!../../src/ui/mobile/*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
/** 銷售工單；後端是真的（sales-order-capture.mjs 用隔離的 SQLite 跑同一套程式），資料全是合成的。 */
const modules=new Set<CyWebModuleCode>(["ORDERS","ORDERS_SHIPPING"]);
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary><main className="cy-shell-main">
 {new URLSearchParams(location.search).get("view")==="tools"?<div style={{display:"flex",justifyContent:"flex-end",gap:8}}><SalesOrderSettingsButton/><NotificationBell isSuperAdmin={false} onNavigate={()=>{}}/></div>:<SalesOrderPage allowedModules={modules}/>}
</main></UnsavedChangesBoundary></FeedbackProvider>);
