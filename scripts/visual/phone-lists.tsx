import {createRoot} from "react-dom/client";
import type {ComponentProps} from "react";
import {CustomerOrders} from "../../src/runtime/modules/StoreCustomerOrders";
import {StoreRepairs} from "../../src/runtime/modules/StoreRepairs";
import {StoreEquipmentRecords} from "../../src/runtime/modules/StoreEquipment";
import {ErpQueryRows} from "../../src/runtime/modules/ErpQueryRows";
import {ErpReceivableQuery} from "../../src/runtime/modules/ErpReceivableQuery";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
/** Phone lists on the shared CompactTable. Synthetic data only. */
const bill=(customerCode:string,customerName:string,n:number)=>({customerCode,customerName,billNo:"610A-2026120100"+n,date:"2026-12-0"+n,salespersonCode:"S01",salespersonName:"測試業務",
 invoiceNo:"AB1234567"+n,receivable:"12000",receivableTax:"600",unpaid:"12600",vouchers:[{voucherNo:"231A-2026120100"+n,date:"2026-12-0"+n,amount:"12600"}]});
const job={result:{id:"v",queryType:"RECEIVABLE",status:"DONE",bills:[bill("C0001","示範中醫診所",1),bill("C0001","示範中醫診所",2),bill("C0002","名稱很長的示範醫療器材股份有限公司台中分公司",3)],items:[],total:3,truncated:false},busy:false,submitting:false,setError:()=>{},start:async()=>{}} as unknown as ComponentProps<typeof ErpReceivableQuery>["job"];
const views={orders:<CustomerOrders canOrdering/>,repairs:<StoreRepairs/>,equipment:<StoreEquipmentRecords onVisits={()=>{}}/>,
 erp:<div className="cy-op-panel"><h3>符合的商品</h3><ErpQueryRows label="搜尋" phoneColumns={[0,1,3,4,5]} columns={["品號","品名","規格","單位","庫存數量","標準售價"]} onItemSelect={code=>{const w=window as unknown as {erpPicked?:string[]};(w.erpPicked??=[]).push(code)}}
   rows={[["A00201","全和舒軟紙膠15cm","15cm x 10m","箱","36","1,200"],["A00739","名稱很長的示範商品名稱會超過手機寬度","","盒","0","350"],["A00016","全和舒軟紙膠10cm","10cm","箱","12","900"]]}/>
  <h3>批號庫存</h3><ErpQueryRows label="批號" columns={["批號","庫存數量","入庫日","有效日期"]} rows={[["L20261","12","2026-10-02","2029-10-01"],["L20262","30","2026-11-02",""]]}/>
  <h3>銷貨明細</h3><ErpQueryRows label="明細" phoneColumns={[1,2,4,7]} columns={["序號","品號","品名","規格","數量","單位","單價","金額","類型","贈/備品量","庫別","批號","備註","原銷貨單"]}
   rows={[["1","A00201","全和舒軟紙膠15cm","15cm","2","箱","1,200","2,400","","","總倉","L20261","",""],["2","A00016","全和舒軟紙膠10cm","10cm","1","箱","900","900","","","總倉","","",""]]}/></div>,
 receivable:<ErpReceivableQuery job={job} canSearchCustomers/>};
const view=(new URLSearchParams(location.search).get("view")??"orders") as keyof typeof views;
createRoot(document.getElementById("root")!).render(<FeedbackProvider><UnsavedChangesBoundary><main style={{maxWidth:1440,padding:12,margin:"0 auto"}}>{views[view]}</main></UnsavedChangesBoundary></FeedbackProvider>);
