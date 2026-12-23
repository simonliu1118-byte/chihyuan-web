import {createRoot} from "react-dom/client";
import type {ComponentProps} from "react";
import {SalesOrderOperationalPage} from "../../src/runtime/modules/SalesOrderOperationalPage";
import {AuditOperationalPage} from "../../src/runtime/modules/AuditOperationalPage";
import {BackupOperationalPage} from "../../src/runtime/modules/BackupOperationalPage";
import {CloudflareUsagePanel} from "../../src/identity/CloudflareUsagePanel";
import {HrLookupSettings} from "../../src/runtime/modules/HrPhase2aSettings";
import {HrLegalWatchSettings} from "../../src/runtime/modules/HrLegalWatchSettings";
import {HrLegalBracketSettings} from "../../src/runtime/modules/HrPayrollSettings";
import {HrBankDirectorySettings} from "../../src/runtime/modules/HrBankDirectorySettings";
import {ItemOperationalPage} from "../../src/runtime/modules/ItemOperationalPage";
import {SharedIdentityPage} from "../../src/identity/SharedIdentityPage";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
/** 單據明細與管理設定的手機緊密表格。Synthetic data only（API 由 phone-details-capture.mjs 模擬）。 */
const day=(date:string,rowsRead:number,rowsWritten:number)=>({date,rowsRead,rowsWritten});
const usage={fetchedAt:"2026-11-30T02:00:00Z",limits:{rowsReadPerDay:5_000_000,rowsWrittenPerDay:100_000},
 today:{...day("2026-11-30",1_204_330,8_210),level:"ok" as const,databases:[{id:"a",name:"chihyuan-web-demo",rowsRead:1_104_330,rowsWritten:8_010},{id:"b",name:"cyid-demo",rowsRead:100_000,rowsWritten:200}]},
 days:[day("2026-11-28",980_120,7_301),day("2026-11-29",1_002_001,6_990),day("2026-11-30",1_204_330,8_210)]};
const session={user:{employeeId:"1",employeeNo:"9001",displayName:"測試管理員",role:"SUPER_ADMIN",isSuperAdmin:true}} as unknown as ComponentProps<typeof BackupOperationalPage>["session"];
const adminSession={user:{employeeId:"E1",employeeNo:"9001",displayName:"測試管理員",workspaceId:"W",workspaceRole:"SUPER_ADMIN",isIdentityAdmin:true,emailVerified:true,email:"boss@example.test",isWorkspaceSuperAdmin:true}} as unknown as ComponentProps<typeof SharedIdentityPage>["session"];
const views={order:()=><SalesOrderOperationalPage/>,audit:()=><AuditOperationalPage role="SUPER_ADMIN"/>,backup:()=><BackupOperationalPage session={session}/>,
 usage:()=><CloudflareUsagePanel report={usage} error={null} loading={false} onRefresh={async()=>{}}/>,shifts:()=><HrLookupSettings kind="shift-types"/>,
 legal:()=><HrLegalWatchSettings/>,brackets:()=><HrLegalBracketSettings/>,bank:()=><HrBankDirectorySettings/>,item:()=><ItemOperationalPage canViewCost/>,registry:()=><SharedIdentityPage session={adminSession}/>,groups:()=><SharedIdentityPage session={adminSession}/>};
const view=(new URLSearchParams(location.search).get("view")??"order") as keyof typeof views;
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary><main style={{maxWidth:1440,padding:12,margin:"0 auto"}}>{views[view]()}</main></UnsavedChangesBoundary></FeedbackProvider>);
