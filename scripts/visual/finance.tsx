import {createRoot} from "react-dom/client";
import {FinancePage} from "../../src/runtime/modules/finance/FinancePage";
import {CustomerReceivableDialog} from "../../src/runtime/modules/finance/CustomerReceivableDialog";
import {FinanceSettingsButton} from "../../src/runtime/modules/finance/FinanceSettings";
import {NotificationBell} from "../../src/runtime/modules/NotificationBell";
import {CustomerOperationalPage} from "../../src/runtime/modules/CustomerOperationalPage";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css","!../../src/ui/overlays/*.css","!../../src/ui/mobile/*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
/** 財務三頁與客戶頁的未收款；資料全是合成的（見 finance-capture.mjs）。 */
const view=new URLSearchParams(location.search).get("view");
const modules=new Set(["ERP_RECEIVABLE_QUERY","FINANCE_RECEIPT_NOTICE","FINANCE_RECONCILE","FINANCE_PAYABLE"] as const);
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary><main className="cy-shell-main">
 {view==="settings"?<FinanceSettingsButton allowedModules={modules}/>:view==="missing"?<div style={{display:"flex",justifyContent:"flex-end"}}><NotificationBell isSuperAdmin onNavigate={()=>{}}/></div>:view==="dialog"?<CustomerReceivableDialog code="C0001" name="示範中醫診所" onClose={()=>{}}/>:view==="customers"?<CustomerOperationalPage role="ADMIN" canViewOrders canViewReceivables/>:<FinancePage allowedModules={modules}/>}
</main></UnsavedChangesBoundary></FeedbackProvider>);
