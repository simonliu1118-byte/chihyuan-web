import {createRoot} from "react-dom/client";
import {HrAttendancePanel} from "../../src/runtime/modules/HrAttendancePanel";
import {HrAttendanceCorrections} from "../../src/runtime/modules/HrAttendanceCorrections";
import {HrLeavePanel} from "../../src/runtime/modules/HrLeavePanel";
import {HrPayrollDetail,type PayrollDetailProps} from "../../src/runtime/modules/HrPayrollDetail";
import {HrSalaryOverview} from "../../src/runtime/modules/HrSalaryOverview";
import {HrBonusPanel} from "../../src/runtime/modules/HrBonusPanel";
import {HrEmployerSupplement} from "../../src/runtime/modules/HrEmployerSupplement";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
/** 人事手機版面。Synthetic data only（API 由 phone-hr-capture.mjs 模擬）。 */
const row={employeeId:9,employeeNo:"3001",name:"測試員工",storeId:1,storeName:"示範門市",voidCount:1,hasSalary:true,
 run:{id:12,status:"draft",revision:1,gross:42800,deductions:1950,net:40850,issues:[],reason:null,paidDays:null,extraEarnings:[]}} as unknown as PayrollDetailProps["row"];
const views={attendance:()=><HrAttendancePanel initialMonth="2026-11"/>,corrections:()=><HrAttendanceCorrections/>,leave:()=><HrLeavePanel/>,
 payroll:()=><HrPayrollDetail row={row} month="2026-11" payDate="2026-12-05" stale={false} busy={false} recalcSignal={0} run={async fn=>{await fn();return true}} notify={()=>{}} ask={async()=>null} confirm={async()=>false}
  onBack={()=>{}} onChanged={async()=>{}} onStale={()=>{}} onFresh={()=>{}} onNavigate={()=>{}} onRaise={()=>{}} onDirtyChange={()=>{}}/>,
 salary:()=><HrSalaryOverview onRaise={()=>{}} refreshToken={0}/>,bonus:()=><HrBonusPanel/>,supplement:()=><HrEmployerSupplement initialMonth="2026-11"/>};
const view=(new URLSearchParams(location.search).get("view")??"attendance") as keyof typeof views;
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary><main style={{maxWidth:1440,padding:12,margin:"0 auto"}}>{views[view]()}</main></UnsavedChangesBoundary></FeedbackProvider>);
