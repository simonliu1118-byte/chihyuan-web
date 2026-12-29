/** 左側清單總覽：載入各模組真正的頁面（假資料由 list-rows-capture.mjs 提供），檢查全系統清單外觀一致。?page= 選頁面。 */
import {createRoot} from "react-dom/client";
import type {ReactNode} from "react";
import {useEffect,useState} from "react";
import {CustomerOperationalPage} from "../../src/runtime/modules/CustomerOperationalPage";
import {ItemOperationalPage} from "../../src/runtime/modules/ItemOperationalPage";
import {SalesOrderOperationalPage} from "../../src/runtime/modules/SalesOrderOperationalPage";
import {DefectOperationalPage} from "../../src/runtime/modules/DefectOperationalPage";
import {WorkLogOperationalPage} from "../../src/runtime/modules/WorkLogOperationalPage";
import {OrderingPage} from "../../src/runtime/modules/OrderingPage";
import {StoreStocktake} from "../../src/runtime/modules/StoreStocktake";
import {OutsourcingOperationalPage} from "../../src/runtime/modules/OutsourcingOperationalPage";
import {HrOperationalPage} from "../../src/runtime/modules/HrOperationalPage";
import {SupplierPage} from "../../src/runtime/modules/supplier/SupplierPage";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import "../../src/app.css";
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css","!../../src/ui/overlays/**","!../../src/ui/mobile/**"],{eager:true});
const pages:Record<string,()=>ReactNode>={customer:()=><CustomerOperationalPage role="ADMIN" canViewOrders canViewReceivables/>,item:()=><ItemOperationalPage/>,sales:()=><SalesOrderOperationalPage/>,
 defect:()=><DefectOperationalPage/>,worklog:()=><WorkLogOperationalPage/>,ordering:()=><OrderingPage/>,stocktake:()=><StoreStocktake role="ADMIN"/>,
 outsourcing:()=><OutsourcingOperationalPage/>,hr:()=><HrOperationalPage/>,supplier:()=><SupplierPage role="ADMIN" canViewOrders/>};
/** 測試用：送出 cy-visual-toggle 事件可離開、再進入頁面（不重新整理）。 */
function Page(){const [open,setOpen]=useState(true);useEffect(()=>{const toggle=()=>setOpen(v=>!v);window.addEventListener("cy-visual-toggle",toggle);return()=>window.removeEventListener("cy-visual-toggle",toggle)},[]);
 return open?pages[new URLSearchParams(location.search).get("page")??"customer"]():null}
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary><main className="cy-shell-main" style={{maxWidth:1440,margin:"auto",padding:12}}>
 <Page/></main></UnsavedChangesBoundary></FeedbackProvider>);
