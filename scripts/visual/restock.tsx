import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {RestockAssist} from "../../src/runtime/modules/RestockAssist";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import "../../src/ui/feedback/toast.css";
/** Synthetic 進貨輔助 result: one 品號 in two 單位, one with a 庫存單位 that differs from its row's. */
const day=(date:string,sold:string,returned="0")=>({date,sold,returned,soldGift:"0",returnedGift:"0"});
const row=(itemCode:string,itemName:string,unit:string,sold:string,returned:string,stock:string|null,stockUnit:string,days:ReturnType<typeof day>[])=>
  ({itemCode,itemName,unit,days,sold,returned,soldGift:"0",returnedGift:"0",stock,stockUnit,stockNote:stock===null?"查無品號":""});
const result:any={id:"visual",queryType:"RESTOCK",status:"DONE",dateFrom:"2026-12-01",dateTo:"2026-12-03",total:5,truncated:false,items:[],fields:[],
 restock:[
  row("A0001","合成口罩","箱","12","1","3","箱",[day("2026-12-01","8"),day("2026-12-03","4","1")]),
  row("A0001","合成口罩","盒","30","0","120","箱",[day("2026-12-02","30")]),
  row("B0002","合成手套","盒","6","0","240","盒",[day("2026-12-01","6")]),
  row("C0003","合成酒精","箱","20","0","120","盒",[day("2026-12-02","20")]),
  row("D0004","合成未建檔品","個","2","0",null,"",[day("2026-12-03","2")]),
 ],queryCreatedAt:"2026-12-03T00:00:00Z",elapsedMs:1000,createdAt:"2026-12-03T00:00:00Z",completedAt:"2026-12-03T00:00:00Z"};
const job:any={result,busy:false,submitting:false,setError(){},start(){}};
const daily=new URLSearchParams(location.search).has("daily");
try{localStorage.setItem("cy-restock-daily",String(daily))}catch{}
createRoot(document.getElementById("root")!).render(<StrictMode><FeedbackProvider><main className="cy-restock-panel" style={{width:daily?1100:780,maxWidth:"100%",boxSizing:"border-box",padding:16,margin:"0 auto",background:"var(--cy-surface)"}}><RestockAssist job={job} canQueryItem canOrdering/></main></FeedbackProvider></StrictMode>);
