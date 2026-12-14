import {createRoot} from "react-dom/client";
import {HrBankAccountPanel} from "../../src/runtime/modules/HrBankAccountPanel";
import {HrBankTransferDialog} from "../../src/runtime/modules/HrBankTransferDialog";
import {NotificationBell} from "../../src/runtime/modules/NotificationBell";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});

const view=new URLSearchParams(location.search).get("view")??"hr";
const rows=[
 {employeeId:1,employeeNo:"9001",name:"林小安",net:41250,changed:false,account:{bankCode:"004",bankName:"臺灣銀行",branchCode:"0037",branchName:"營業部",accountNo:"123456789012",accountName:"林小安"}},
 {employeeId:2,employeeNo:"9002",name:"陳小明",net:38000,changed:true,account:{bankCode:"822",bankName:"中國信託商業銀行",branchCode:"0015",branchName:"敦北分行",accountNo:"4321000987654",accountName:"陳小明"}},
 {employeeId:3,employeeNo:"9003",name:"王小華",net:52300,changed:false,account:null},
];
const page=view==="payroll"?<HrBankTransferDialog month="2026-12" rows={rows} onClose={()=>{}}/>
 :view==="bell"?<div style={{display:"flex",justifyContent:"flex-end"}}><NotificationBell onNavigate={()=>{}}/></div>
 :<section className="cy-op-panel cy-my-profile"><HrBankAccountPanel hr={view==="hr"} base={view==="hr"?"/api/business/hr/employees/9/bank-account":"/api/business/hr/me/bank-account"}
   lookupUrl={view==="hr"?"/api/business/hr/bank-directory":"/api/business/hr/me/bank-directory"} resetKey={9} defaultName="林小安"/></section>;
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary>
 <main className="cy-shell-main" style={{maxWidth:1440,margin:"auto",paddingInline:12,paddingTop:12}}>{page}</main>
</UnsavedChangesBoundary></FeedbackProvider>);
