import {StrictMode,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {CnPurchasePanel,type CnOrder} from "../../src/runtime/modules/CnPurchasePanel";
import {UnsavedChangesBoundary} from "../../src/ui/foundation/useUnsavedChangesGuard";
import {FeedbackProvider} from "../../src/ui/feedback/FeedbackProvider";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
import "../../src/ui/forms.css";
import "../../src/ui/data/data-view.css";
import "../../src/ui/overlays/overlay.css";
import "../../src/ui/mobile/mobile.css";
import "../../src/ui/feedback/toast.css";
import "../../src/runtime/modules/hr-operational.css";
const order=(window as any).__CN_ORDER__ as CnOrder|undefined;
function App(){const [o,setO]=useState<CnOrder>(()=>({id:1,sourceId:1,sourceName:"中國貨",sourceKind:"CN_REGULAR",status:"SENT",storedStatus:"SENT",plannedSendDate:"2026-11-10",sentAt:"2026-11-10T02:00:00Z",note:"",version:1,revision:1,createdAt:"2026-11-10T02:00:00Z",updatedAt:"2026-11-10T02:00:00Z",receipts:[],revisions:[],
 lines:[["示範商品甲",10],["示範商品乙",20],["示範商品丙",5]].map(([n,q],i)=>({id:i+1,section:"OTHER" as const,sortOrder:i+1,itemCode:"",itemName:String(n),vendorItemCode:"",vendorItemName:"",vendorNameFollows:false,spec:"",quantityText:String(q),quantity:Number(q),unit:"個",note:"",closedAs:null,closedNote:"",received:0,publisher:"",author:""}))}));
 const dirty=useRef(false);
 return <CnPurchasePanel order={o} onSaved={setO} onError={e=>console.log("ERR",e)} onNotice={()=>{}} confirm={async()=>true} dirtyRef={dirty} canReceive={false} onReceive={()=>{}}/>;}
void order;
createRoot(document.getElementById("root")!).render(<StrictMode><FeedbackProvider><UnsavedChangesBoundary><main style={{maxWidth:1440,padding:16,margin:"0 auto"}}><App/></main></UnsavedChangesBoundary></FeedbackProvider></StrictMode>);
