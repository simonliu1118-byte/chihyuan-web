import {useEffect,useId,useState,type FormEvent} from "react";
import {ApiClientError} from "../../api/client";
import {RecordSheet,RecordRows,type RowColumn} from "../../ui/forms/RecordSheet";
import {EntryTable,EntryHeading} from "../../ui/forms/EntryTable";
import {Field} from "../../ui/forms/Field";
import {DateInput} from "../../ui/forms/DateInput";
import {Dialog} from "../../ui/overlays/Dialog";
import {ModuleSections} from "../../ui/mobile/ModuleSections";
import {ListRow} from "../../ui/mobile/ListRow";
import {ActionBar} from "../../ui/mobile/ActionBar";
import {DataViewToolbar} from "../../ui/data/DataViewToolbar";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {MasterDetailBack,useMasterDetailPane} from "../../ui/layout/MasterDetail";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {OverflowMenu} from "../../ui/mobile/OverflowMenu";
import {EntityPicker} from "../../ui/pickers/EntityPicker";
import {StockGauge} from "../../ui/data/StockGauge";
import {ExpandToggle} from "../../ui/data/ExpandToggle";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {formatDate} from "../../ui/foundation/format";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {StatusFilter} from "../../ui/data/StatusFilter";
import {FeedbackBanner,useFeedbackMessage} from "../../ui/feedback/FeedbackProvider";
import {MasterDetailEmpty} from "../../ui/layout/MasterDetail";
import type {StatusTone} from "./status-flow";
import {taipeiToday} from "../../../shared/erp-query-history";
import {formatScaled4,formatMoney2,parseScaled4} from "../../../shared/fixed-point";
import {loadOutsourcingLookups,searchContractors,searchBoms,loadBomDetail} from "../api/outsourcing-runtime-client";
import {SegmentedControl} from "../../ui/primitives/SegmentedControl";
import {flowApi,type FlowOrder,type FlowOrderRow,type FlowStock,type FlowStatus,type Statement} from "../api/outsourcing-flow-client";
import {OrderDetail,ListProgress,flowStatusLabel,flowStatusTone,flowStatusOrder,qtyText,moneyText,shortDate} from "./OutsourcingFlowView";
import {InspectionBody,StockInBody,StockInView,newInspectionDraft,inspectionDraftFrom,inspectionPayload,inspectionProblem,newStockInDraft,stockInPayload,stockInProblem,
 type InspectionDraft,type StockInDraft} from "./OutsourcingFlowDialogs";
import {ContractorWorkspace,BomWorkspace,outsourcingErrorMessage} from "./OutsourcingMasterData";
import type {BomSummary,ContractorSummary} from "../../../shared/contractor-outsourcing";
import type {OutsourcingItemOption} from "../../../shared/business-lookups";
import "./outsourcing-operational.css";

type Tab="orders"|"statements"|"stock"|"master";
type ItemDraft={key:number;item:OutsourcingItemOption|null;quantity:string;unit:string;bomId:number|null};
type OrderDraft={contractorId:number|null;orderDate:string;note:string;products:ItemDraft[]};
type Action="issue"|"inspection"|"stock-in"|"stock-in-view"|"return"|"adjust"|"statement-create"|"statement-edit"|"payment"|"close"|"stock-history"|null;
type MaterialDraft={key:number;item:OutsourcingItemOption|null;quantity:string;unit:string};
const tabs:readonly {key:Tab;label:string}[]=[
 {key:"orders",label:"代工單"},{key:"statements",label:"對帳付款"},{key:"stock",label:"代工庫存"},
 {key:"master",label:"基本資料"}
];
const statusLabel:Record<string,string>={...flowStatusLabel,draft:"草稿",confirmed:"已確認",partial:"部分付款",paid:"已付清"};
const statusTone:Record<string,StatusTone>={...flowStatusTone,draft:"warning",confirmed:"info",partial:"info",paid:"success"};
const orderStatusOptions=flowStatusOrder.map(code=>({code,label:statusLabel[code],tone:statusTone[code]}));
const statementStatusOptions=(["draft","confirmed","partial","paid"] as const).map(code=>({code,label:statusLabel[code],tone:statusTone[code]}));
/** draft until confirmed; afterwards the payment state decides. */
const statementState=(s:{status_code:string;paymentStatus:string})=>s.status_code==="draft"?"draft":s.paymentStatus==="paid"||s.paymentStatus==="partial"?s.paymentStatus:"confirmed";
const chip=(code:string)=><StatusChip tone={statusTone[code]??"neutral"}>{statusLabel[code]??code}</StatusChip>;
const searchItems=async(q:string)=>(await loadOutsourcingLookups({itemQuery:q,limit:30})).items;
const number=qtyText;
const money=moneyText;
let nextKey=0;
const scaledQty=(text:string)=>{try{return text.trim()===""?0:parseScaled4(text.trim());}catch{return 0;}};
const newLine=():ItemDraft=>({key:++nextKey,item:null,quantity:"",unit:"",bomId:null});
const newMaterial=():MaterialDraft=>({key:++nextKey,item:null,quantity:"",unit:""});
/** Record header actions: same compact buttons as 叫貨／門市. */
const button=(text:string,fn:()=>void,busy:boolean,primary=false)=><button type="button" className={"cy-op-button compact"+(primary?" primary":"")} disabled={busy} onClick={fn}>{text}</button>;
/** Row-level actions inside tables: small soft buttons. */
function Grid({label,headers,children}:{label:string;headers:readonly string[];children:React.ReactNode}){
 return <EntryTable label={label}><thead><tr>{headers.map(h=><th key={h} scope="col"><EntryHeading>{h}</EntryHeading></th>)}</tr></thead><tbody><tr>{children}</tr></tbody></EntryTable>;
}
function Cell({label,children}:{label:string;children:React.ReactElement}){
 return <td><Field label={label} presentation="cell">{children}</Field></td>;
}
function ItemSelect({value,onChange,disabled=false}:{value:OutsourcingItemOption|null;onChange:(v:OutsourcingItemOption|null)=>void;disabled?:boolean}){
 return <EntityPicker label="商品" value={value} onSelect={onChange} search={searchItems}
 getKey={r=>r.id} getLabel={r=>r.itemNo+" "+r.name} disabled={disabled} minQueryLength={0}/>;
}
function unitSelect(item:OutsourcingItemOption|null,unit:string,change:(s:string)=>void,busy:boolean){
 return <select className="cy-sheet-input" disabled={busy||!item} value={unit} onChange={e=>change(e.target.value)}>
 {(item?.allowedUnits??[]).map(u=><option key={u} value={u}>{u}</option>)}</select>;
}

export function OutsourcingOperationalPage(){
 const actionFormId=useId();
 const [tab,setTab]=useState<Tab>("orders");
 const compact=useCompactLayout();
 const orderPane=useMasterDetailPane();
 const statementPane=useMasterDetailPane();
 const [masterEditing,setMasterEditing]=useState(false);
 const {confirm,confirmationDialog}=useConfirmation();
 const [epoch,refresh]=useState(0);
 const [contractors,setContractors]=useState<ContractorSummary[]>([]);
 const [boms,setBoms]=useState<BomSummary[]>([]);
 const [orders,setOrders]=useState<FlowOrderRow[]>([]);
 const [order,setOrder]=useState<FlowOrder|null>(null);
 const [orderId,setOrderId]=useState<number|null>(null);
 const [orderSearch,setOrderSearch]=useState("");
 const [draft,setDraft]=useState<OrderDraft|null>(null);
 const [stock,setStock]=useState<FlowStock[]>([]);
 const [showAllStock,setShowAllStock]=useState(false);
 const [stockSearch,setStockSearch]=useState("");
 const [stockGroups,setStockGroups]=useState<Awaited<ReturnType<typeof flowApi.groupedStock>>["items"]>([]);
 const [stockHistory,setStockHistory]=useState<Record<string,unknown>[]>([]);
 const [preview,setPreview]=useState<Awaited<ReturnType<typeof flowApi.consumptionPreview>>["items"]>([]);
 const [stockContractor,setStockContractor]=useState<number|null>(null);
 const [stockRevision,setStockRevision]=useState<number|null>(null);
 const [statements,setStatements]=useState<Statement[]>([]);
 const [statement,setStatement]=useState<Statement|null>(null);
 const [statementId,setStatementId]=useState<number|null>(null);
 const [action,setAction]=useState<Action>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessageRaw,reportError,messageTone]=useFeedbackMessage<string|null>(null);
 const setError=(value:string)=>{if(value)reportError(value);else setMessageRaw(null);};
 const setMessage=(value:string)=>setMessageRaw(value||null);
 const [orderStatus,setOrderStatus]=useState("");
 const [statementStatus,setStatementStatus]=useState("");
 const [collapsed,setCollapsed]=useState<Record<number,boolean>>({});
 const [entryDate,setEntryDate]=useState(taipeiToday());
 const [entryNote,setEntryNote]=useState("");
 const [materials,setMaterials]=useState<MaterialDraft[]>([]);
 const [inspection,setInspection]=useState<InspectionDraft|null>(null);
 const [stockInDraft,setStockInDraft]=useState<StockInDraft|null>(null);
 const [viewStockInId,setViewStockInId]=useState<number|null>(null);
 const [masterSection,setMasterSection]=useState<"contractors"|"boms">("contractors");
 const [statementContractor,setStatementContractor]=useState<number|null>(null);
 const [stockKind,setStockKind]=useState<"return"|"adjust">("return");
 const [stockReason,setStockReason]=useState("盤點差異");
 const [stockActual,setStockActual]=useState(true);
 const [statementVendor,setStatementVendor]=useState<number|null>(null);
 const [statementMonth,setStatementMonth]=useState(taipeiToday().slice(0,7));
 const [statementMode,setStatementMode]=useState<"month"|"selection">("selection");
 const [unbilled,setUnbilled]=useState<Record<string,any>[]>([]);
 const [selectedUnbilled,setSelectedUnbilled]=useState<number[]>([]);
 const [priceRows,setPriceRows]=useState<{id:number;unitPrice:string}[]>([]);
 const [adjustments,setAdjustments]=useState<{key:number;description:string;amount:string;source:number|null}[]>([]);
 const [paymentAmount,setPaymentAmount]=useState("");
 const [paymentMethod,setPaymentMethod]=useState("transfer");

 useEffect(()=>{
  let live=true;
  Promise.all([searchContractors({limit:100}),searchBoms({limit:100}),flowApi.listOrders(),flowApi.statements(),flowApi.stock(undefined,showAllStock),flowApi.groupedStock(undefined,showAllStock)])
   .then(([c,b,o,s,g,groups])=>{if(!live)return;setContractors([...c.items]);setBoms([...b.items]);setOrders(o.items);
    setStatements(s.items);setStock(g.items);setStockGroups(groups.items);}).catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
  return()=>{live=false;};
 },[epoch,showAllStock]);
 useEffect(()=>{
  if(orderId==null){setOrder(null);return;}
  let live=true;flowApi.order(orderId).then(o=>{if(live)setOrder(o);}).catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
  return()=>{live=false;};
 },[orderId,epoch]);
 useEffect(()=>{
  if(statementId==null){setStatement(null);return;}
  let live=true;flowApi.statement(statementId).then(s=>{if(live)setStatement(s);}).catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
  return()=>{live=false;};
 },[statementId,epoch]);
 useEffect(()=>{
  if(action!=="statement-create"||statementVendor==null)return;
  let live=true;flowApi.unbilled(statementVendor,statementMode==="month"?statementMonth:undefined).then(x=>{
   if(!live)return;setUnbilled(x.items);setSelectedUnbilled(x.items.map(i=>i.stock_in_item_id));
  }).catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
  return()=>{live=false;};
 },[action,statementVendor,statementMonth,statementMode]);

 useEffect(()=>{
   if(action!=="stock-in"||!order||!stockInDraft)return;
   const lines=stockInDraft.lines.map(l=>{
     const q=scaledQty(l.passed)+scaledQty(l.deducted);
     return {orderProductId:l.orderProductId,quantity:formatScaled4(q),unit:l.unit,...(l.noConsumption?{bomRecipeId:null,noConsumption:true}:{bomRecipeId:l.bomId})};
   }).filter(l=>Number(l.quantity)>0);
   if(!lines.length){setPreview([]);return;}
   let live=true;flowApi.consumptionPreview(order.id,lines).then(result=>{if(live)setPreview(result.items);})
     .catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
   return()=>{live=false;};
 },[action,order?.id,stockInDraft]);
 const loadStockRevision=(contractorId:number|null)=>{
   if(contractorId==null){setStockRevision(null);return()=>{};}
   let live=true;flowApi.stock(contractorId,true).then(r=>{if(live)setStockRevision(r.stockRevision);})
     .catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
   return()=>{live=false;};
 };
 // The revision is read when the return / count form opens (or the contractor changes), never at submit time.
 useEffect(()=>{
   if(action!=="return"&&action!=="adjust"){setStockRevision(null);return;}
   return loadStockRevision(stockContractor);
 },[action,stockContractor]);
 useEffect(()=>{
   if(action!=="stock-history")return;
   let live=true;flowApi.history(stockContractor??undefined).then(r=>{if(live)setStockHistory(r.items);})
     .catch(e=>{if(live)setError(outsourcingErrorMessage(e));});
   return()=>{live=false;};
 },[action,stockContractor,epoch]);
 async function switchTab(value:Tab){
   if(value===tab||busy)return;
   if(draft && !(await confirm({title:"放棄代工單修改",description:"代工單尚未儲存，確定放棄？",confirmLabel:"放棄修改",confirmTone:"danger"})))return;
   if(masterEditing && !(await confirm({title:"放棄主檔修改",description:"協力廠商或 BOM 尚未儲存，確定切換頁籤？",confirmLabel:"切換",confirmTone:"danger"})))return;
   setDraft(null);setAction(null);setTab(value);
   orderPane.close();statementPane.close();
 }
 const reload=()=>refresh(e=>e+1);
 const run=async(task:()=>Promise<unknown>,after?:()=>void,onError?:(e:unknown)=>void)=>{
  if(busy)return;setBusy(true);setError("");
  try{const done=await task();setMessage(typeof done==="string"?done:"已儲存");setAction(null);after?.();reload();}
  catch(e){setError(outsourcingErrorMessage(e));onError?.(e);}finally{setBusy(false);}
 };
 function openOrderCreate(){setDraft({contractorId:contractors[0]?.id??null,orderDate:taipeiToday(),note:"",products:[newLine()]});setOrderId(null);setOrder(null);orderPane.open();}
 async function startOrderEdit(){
   if(!order||order.issues.length||order.inspections.length||order.closed_at)return;
   setBusy(true);setError("");
   try {
     const options=(await loadOutsourcingLookups({itemIds:order.products.map(p=>p.item_id),limit:100})).items;
     setDraft({contractorId:order.contractor_id,orderDate:order.order_date,note:order.note??"",
       products:order.products.map(p=>({key:++nextKey,item:options.find(x=>x.id===p.item_id)??null,
         bomId:p.bom_recipe_id,quantity:formatScaled4(p.planned_quantity),unit:p.unit}))});
   }catch(e){setError(outsourcingErrorMessage(e));}finally{setBusy(false);}
 }

 function patchLine(index:number,value:Partial<ItemDraft>){setDraft(d=>d?{...d,products:d.products.map((p,i)=>i===index?{...p,...value}:p)}:d);}
 function selectFinished(index:number,item:OutsourcingItemOption|null){
  const options=boms.filter(b=>b.isActive&&b.finishedItemId===item?.id);
  patchLine(index,{item,unit:item?.baseUnit??"",bomId:options.length===1?options[0].id:null});
 }
 const orderColumns:RowColumn<ItemDraft>[]=[
  {label:"成品",view:p=>p.item?.name??"—",edit:(p,i)=><ItemSelect value={p.item} onChange={v=>selectFinished(i,v)}/>},
  {label:"BOM",view:p=>boms.find(b=>b.id===p.bomId)?.recipeRef??"—",edit:(p,i)=><select className="cy-sheet-input" value={p.bomId??""} onChange={e=>patchLine(i,{bomId:e.target.value?Number(e.target.value):null})}>
    <option value="">不指定</option>{boms.filter(b=>b.isActive&&b.finishedItemId===p.item?.id).map(b=><option key={b.id} value={b.id}>{b.recipeRef}</option>)}</select>},
  {label:"預計數量",width:"120px",view:p=>p.quantity,edit:(p,i)=><input className="cy-sheet-input" inputMode="decimal" value={p.quantity} onChange={e=>patchLine(i,{quantity:e.target.value})}/>},
  {label:"單位",width:"110px",view:p=>p.unit,edit:(p,i)=>unitSelect(p.item,p.unit,v=>patchLine(i,{unit:v}),busy)},
];
 function begin(actionName:Action){
  setAction(actionName);setEntryDate(taipeiToday());setEntryNote("");setError("");
  setMaterials([newMaterial()]);
  if(actionName==="issue"&&order){
    void flowApi.issueSuggestion(order.id).then(async suggestions=>{
      const choices=(await loadOutsourcingLookups({itemIds:suggestions.items.map(i=>i.itemId),limit:100})).items;
      setMaterials(suggestions.items.length?suggestions.items.map(i=>({key:++nextKey,
        item:choices.find(x=>x.id===i.itemId)??null,quantity:i.quantity,unit:i.unit})):[newMaterial()]);
    }).catch(e=>setError(outsourcingErrorMessage(e)));
  }
  if(actionName==="statement-create"){const vendor=statementVendor??contractors[0]?.id??null;setStatementVendor(vendor);setStatementMode(contractors.find(c=>c.id===vendor)?.billingMethod==="monthly"?"month":"selection");}
  if(actionName==="statement-edit"&&statement){
   setPriceRows(statement.lines.map(l=>({id:l.id,unitPrice:l.unit_price==null?"":formatScaled4(l.unit_price)})));
   setAdjustments(statement.adjustments.map(a=>({key:++nextKey,description:a.description,amount:formatMoney2(a.amount),source:a.source_stock_in_item_id})));
  }
 }
 function beginInspection(){
  if(!order)return;setAction("inspection");setError("");setInspection(newInspectionDraft(order,taipeiToday()));
 }
 function beginInspectionEdit(inspectionId:number){
  const found=order?.inspections.find(i=>i.id===inspectionId);if(!order||!found)return;
  setAction("inspection");setError("");setInspection(inspectionDraftFrom(order,found));
 }
 function beginStockIn(ids:number[]|null){
  if(!order)return;setAction("stock-in");setError("");setPreview([]);setStockInDraft(newStockInDraft(order,ids,taipeiToday()));
 }
 function openStockIn(id:number){setViewStockInId(id);setAction("stock-in-view");}
 function patchMaterial(index:number,update:Partial<MaterialDraft>){setMaterials(rows=>rows.map((r,i)=>i===index?{...r,...update}:r));}
 const materialColumns:RowColumn<MaterialDraft>[]=[
  {label:"料件",view:p=>p.item?.name??"",edit:(p,i)=><ItemSelect value={p.item} onChange={v=>patchMaterial(i,{item:v,unit:v?.baseUnit??""})}/>},
  {label:action==="adjust"?(stockActual?"實際數量":"增減量"):"數量",width:"150px",view:p=>p.quantity,edit:(p,i)=><input className="cy-sheet-input" inputMode="decimal" value={p.quantity} onChange={e=>patchMaterial(i,{quantity:e.target.value})}/>},
  {label:"單位",width:"120px",view:p=>p.unit,edit:(p,i)=>unitSelect(p.item,p.unit,v=>patchMaterial(i,{unit:v}),busy)}
 ];
 async function submitAction(e:FormEvent){
  e.preventDefault();
  if(action==="issue"&&order)await run(()=>flowApi.issue(order.id,{expectedRevision:order.revision,date:entryDate,note:entryNote,
    items:materials.filter(x=>x.item&&x.quantity).map(x=>({itemId:x.item!.id,quantity:x.quantity,unit:x.unit}))}));
  if(action==="inspection"&&order&&inspection){
   const problem=inspectionProblem(inspection);
   if(problem){setError(problem);return;}
   const payload=inspectionPayload(inspection);
   await run(async()=>{
    const saved=inspection.id?await flowApi.updateInspection(order.id,inspection.id,{...payload,expectedRevision:order.revision})
      :await flowApi.inspect(order.id,{...payload,expectedRevision:order.revision});
    setOrder(saved);
    return saved.createdStockIn?"已儲存，入庫單 "+saved.createdStockIn.stock_in_ref:"已儲存";
   },()=>setInspection(null));
  }
  if(action==="stock-in"&&order&&stockInDraft){
   const problem=stockInProblem(stockInDraft);
   if(problem){setError(problem);return;}
   await run(async()=>{
    const saved=await flowApi.createStockIn(order.id,{...stockInPayload(stockInDraft),expectedRevision:order.revision});
    setOrder(saved);
    return saved.createdStockIn?"已儲存，入庫單 "+saved.createdStockIn.stock_in_ref:"已儲存";
   },()=>setStockInDraft(null));
  }
  if((action==="return"||action==="adjust")&&stockContractor)
   await run(()=>flowApi.stockEvent({contractorId:stockContractor,expectedStockRevision:stockRevision,type:action,date:entryDate,reason:stockReason,note:entryNote,
    items:materials.filter(x=>x.item&&x.quantity).map(x=>({itemId:x.item!.id,unit:x.unit,
      ...(action==="return"?{quantity:x.quantity}:stockActual?{actualQuantity:x.quantity}:{delta:x.quantity})}))}),undefined,e=>{
    // 409: the stock changed (or the form was already submitted). Re-read the revision and drop the stale quantities.
    if(e instanceof ApiClientError&&e.status===409){loadStockRevision(stockContractor);setMaterials([newMaterial()]);}
   });
  if(action==="close"&&order)await run(()=>flowApi.close(order.id,order.revision,entryNote));
  if(action==="statement-create"&&statementVendor)await run(async()=>{
   const s=await flowApi.createStatement({contractorId:statementVendor,date:entryDate,month:statementMode==="month"?statementMonth:null,stockInItemIds:selectedUnbilled});
   setStatementId(s.id);setTab("statements");
  });
  if(action==="statement-edit"&&statement)await run(()=>flowApi.editStatement(statement.id,{expectedRevision:statement.revision,
   lines:priceRows.map(r=>({id:r.id,unitPrice:r.unitPrice})),adjustments:adjustments.map(a=>({description:a.description,amount:a.amount,...(a.source?{sourceStockInItemId:a.source}:{})}))}));
  if(action==="payment"&&statement)await run(()=>flowApi.addPayment(statement.id,{expectedRevision:statement.revision,date:entryDate,method:paymentMethod,amount:paymentAmount,note:entryNote}));
 }

 const orderCounts:Record<string,number>={};for(const o of orders)for(const flag of o.flags)orderCounts[flag]=(orderCounts[flag]??0)+1;
 const shownOrders=orders.filter(row=>(!orderStatus||row.flags.includes(orderStatus as FlowStatus))&&(!orderSearch||row.outsourcing_ref.includes(orderSearch)||row.contractor_name_snapshot.includes(orderSearch)));
 const orderFilter=<StatusFilter label="代工單狀態" value={orderStatus} onChange={setOrderStatus} counts={orderCounts} options={orderStatusOptions}/>;
 const statementCounts:Record<string,number>={};for(const st of statements){const k=statementState(st);statementCounts[k]=(statementCounts[k]??0)+1;}
 const shownStatements=statements.filter(st=>(!statementStatus||statementState(st)===statementStatus)&&(statementContractor==null||st.contractor_id===statementContractor));
 const statementFilter=<StatusFilter label="對帳狀態" value={statementStatus} onChange={setStatementStatus} counts={statementCounts} options={statementStatusOptions}/>;
 const statementVendorFilter=<select className="cy-op-input cy-out-filter-select" aria-label="協力廠商" value={statementContractor??""} onChange={e=>setStatementContractor(Number(e.target.value)||null)}>
  <option value="">全部廠商</option>{contractors.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select>;
 const matchStock=(name:string,r:{itemNo:string;itemName:string})=>!stockSearch||name.includes(stockSearch)||r.itemNo.includes(stockSearch)||r.itemName.includes(stockSearch);
 const visibleStock=stockGroups.filter(v=>(stockContractor==null||v.contractorId===stockContractor)&&v.groups.some(g=>g.items.some(r=>matchStock(v.contractorName,r))));
 /** Row actions open 退料／盤點調整 with that contractor and item already filled in. */
 async function beginStock(kind:"return"|"adjust",contractorId:number,itemId:number){
  setStockKind(kind);setStockContractor(contractorId);begin(kind);
  try{const item=(await loadOutsourcingLookups({itemIds:[itemId],limit:1})).items[0]??null;
   setMaterials([{key:++nextKey,item,quantity:"",unit:item?.baseUnit??""}]);}catch(e){setError(outsourcingErrorMessage(e));}
 }
 async function openOrder(id:number){
  if(draft&&!(await confirm({title:"放棄代工單修改",description:"代工單尚未儲存，確定放棄？",confirmLabel:"放棄修改",confirmTone:"danger"})))return;
  setDraft(null);setOrderId(id);orderPane.open();
 }
 /** Destructive or reversing actions always ask first (same as 叫貨／門市). */
 async function confirmRun(title:string,description:string,label:string,task:()=>Promise<unknown>,after?:()=>void){
  if(!(await confirm({title,description,confirmLabel:label,confirmTone:"danger"})))return;
  await run(task,after);
 }
 return <div className="cy-op-module cy-outsourcing-op">
  {confirmationDialog}
  <ModuleSections label="委外代工功能" sections={tabs} value={tab} onChange={value=>void switchTab(value)}/>
  <FeedbackBanner message={message} tone={messageTone}/>
  {tab==="orders"?<div className="cy-md cy-op-master-detail" data-pane={orderPane.pane}>
    <section className="cy-op-panel cy-md-list" aria-label="代工單清單">
     {compact?<DataViewToolbar searchValue={orderSearch} onSearchChange={setOrderSearch} searchLabel="搜尋代工單" searchPlaceholder="搜尋廠商、單號"
       filters={orderFilter} activeFilterCount={orderStatus?1:0}
       actions={<button type="button" className="cy-op-button primary" disabled={busy} onClick={openOrderCreate}>＋ 新增代工單</button>}
       resultSummary={"共 "+shownOrders.length+" 筆"}/>
     :<div className="cy-md-toolbar">
       <div className="cy-md-toolbar-lead">
        <button type="button" className="cy-op-button primary" disabled={busy} onClick={openOrderCreate}>＋ 新增代工單</button>
        <input className="cy-op-input" type="search" aria-label="搜尋代工單" placeholder="搜尋廠商、單號" value={orderSearch} onChange={e=>setOrderSearch(e.target.value)}/>
       </div>
       {orderFilter}
       <div className="cy-md-count">共 {shownOrders.length} 筆</div>
     </div>}
     <div className="cy-op-list">
      {shownOrders.map(row=>{const first=row.products[0],summary=first?first.item_name+" ×"+qtyText(first.planned_quantity)+(row.products.length>1?" 等 "+row.products.length+" 項":""):"";
       return compact?<ListRow key={row.id} title={row.contractor_name_snapshot}
         subtitle={row.outsourcing_ref+" · "+summary} trailing={chip(row.statusCode)}
         selected={row.id===orderId} onClick={()=>void openOrder(row.id)}/>
       :<button type="button" key={row.id} className={"cy-op-list-row cy-status-row cy-out-order-row"+(row.id===orderId?" active":"")}
         aria-current={row.id===orderId?"true":undefined} onClick={()=>void openOrder(row.id)}>
         <strong><span className="cy-mono">{row.outsourcing_ref}</span> {row.contractor_name_snapshot}</strong>{chip(row.statusCode)}
         <span className="cy-out-order-sub">{summary}・{shortDate(row.order_date)}</span><ListProgress products={row.products}/>
       </button>;})}
      {!shownOrders.length?<div className="cy-op-empty">{orders.length?"沒有符合條件的代工單。":"尚無代工單。"}</div>:null}
     </div>
    </section>
    <section className="cy-op-panel cy-md-detail"><MasterDetailBack label="代工單清單" onBack={()=>{setDraft(null);orderPane.close();}} disabled={busy}/>
     {draft?<form onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();void run(async()=>{
       const payload={contractorId:draft.contractorId,orderDate:draft.orderDate,note:draft.note,
         products:draft.products.map(p=>({itemId:p.item?.id,bomRecipeId:p.bomId,quantity:p.quantity,unit:p.unit}))};
       const saved=orderId&&order?await flowApi.updateOrder(orderId,{...payload,expectedRevision:order.revision}):await flowApi.createOrder(payload);
       setOrderId(saved.id);setOrder(saved);setDraft(null);});}}>
       <div className="cy-record-header cy-edit-header"><div><h2>{orderId?"修改代工單":"新增代工單"}</h2></div>
        {compact?null:<div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={()=>setDraft(null)}>取消</button><button className="cy-op-button primary" disabled={busy}>{orderId?"儲存修改":"建立代工單"}</button></div>}</div>
       <RecordSheet label="代工單資料" editing rows={[
        {columns:"2fr 1fr 1fr",cells:[
         {label:"協力廠商",required:true,view:contractors.find(c=>c.id===draft.contractorId)?.displayName??"",edit:<select className="cy-sheet-input" value={draft.contractorId??""} onChange={e=>setDraft({...draft,contractorId:Number(e.target.value)||null})}><option value="">請選擇</option>{contractors.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select>},
         {label:"工單日期",required:true,view:draft.orderDate,edit:<DateInput value={draft.orderDate} onChange={v=>setDraft({...draft,orderDate:v})}/>},
         {label:"狀態",view:"待發料"}
        ]},
        {columns:"1fr",cells:[{label:"備註",view:draft.note,edit:<input className="cy-sheet-input" value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/>}]}
       ]}/>
       <RecordRows title="成品" editing columns={orderColumns} rows={draft.products} rowKey={p=>p.key} onInsert={i=>setDraft(d=>d?{...d,products:[...d.products.slice(0,i+1),newLine(),...d.products.slice(i+1)]}:d)} onRemove={i=>setDraft(d=>d?{...d,products:d.products.filter((_,j)=>i!==j)}:d)}/>
       {compact?<ActionBar><button type="button" className="cy-op-button" disabled={busy} onClick={()=>setDraft(null)}>取消</button><button className="cy-op-button primary" disabled={busy}>{orderId?"儲存修改":"建立代工單"}</button></ActionBar>:null}
      </form>:order?<OrderDetail order={order} billing={contractors.find(c=>c.id===order.contractor_id)?.billingMethod??null} busy={busy} compact={compact}
        onEdit={()=>void startOrderEdit()} onIssue={()=>begin("issue")} onInspect={beginInspection} onStockIn={beginStockIn}
        onEditInspection={beginInspectionEdit}
        onCancelInspection={id=>void confirmRun("取消收回驗收","這批驗收會作廢；退回重做的數量也會一併取消。","取消驗收",()=>flowApi.cancelInspection(order.id,id,order.revision))}
        onCancelIssue={id=>void confirmRun("取消發料","會把這次發料從廠商庫存扣回，並留下紀錄。","取消發料",()=>flowApi.cancelIssue(order.id,id,order.revision))}
        onOpenStockIn={openStockIn}
        onGoStatements={()=>{setStatementContractor(order.contractor_id);setStatementStatus("");void switchTab("statements");}}
        menu={<OverflowMenu items={[
          ...(order.closed_at?[{label:"重新開啟",disabled:busy,onClick:()=>void confirmRun("重新開啟代工單","重新開啟後可以繼續發料、驗收與入庫。","重新開啟",()=>flowApi.reopen(order.id,order.revision))}]
            :[{label:"結案",disabled:busy,onClick:()=>begin("close")}]),
          ...(!order.issues.length&&!order.inspections.length?[{label:"刪除代工單",danger:true,disabled:busy,onClick:()=>void confirmRun("刪除代工單","刪除後無法復原，確定刪除這張代工單？","刪除",()=>flowApi.deleteOrder(order.id,order.revision),()=>{setOrderId(null);orderPane.close();})}]:[])]}/>}/>
      :<MasterDetailEmpty title="尚未選擇代工單" hint="從左邊選一張代工單，或按「＋ 新增代工單」。"/>}
    </section>
   </div>:null}

  {tab==="stock"?<section className="cy-op-panel">
   <div className="cy-out-stock-toolbar">
    <input className="cy-op-input" type="search" aria-label="搜尋廠商或料件" placeholder="搜尋廠商、料件" value={stockSearch} onChange={e=>setStockSearch(e.target.value)}/>
    <select className="cy-op-input" aria-label="協力廠商" value={stockContractor??""} onChange={e=>setStockContractor(Number(e.target.value)||null)}>
      <option value="">全部廠商</option>{contractors.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select>
    <label className="cy-out-check"><input type="checkbox" checked={showAllStock} onChange={e=>setShowAllStock(e.target.checked)}/> 顯示零庫存</label>
    <span className="cy-out-spacer"/>
    {button("異動紀錄",()=>begin("stock-history"),busy)}
   </div>
   {visibleStock.map(v=>{const open=!collapsed[v.contractorId];return <section key={v.contractorId} className="cy-out-stock-block">
     <div className="cy-out-stock-head"><strong>{v.contractorName}</strong><span>{v.billingMethod==="monthly"?"月結":"單次付款"} · {new Set(v.groups.flatMap(g=>g.items.map(r=>r.itemId))).size} 種料件</span>
      <span className="cy-out-spacer"/><ExpandToggle variant="text" expanded={open} label={v.contractorName} onToggle={()=>setCollapsed(c=>({...c,[v.contractorId]:open}))}/></div>
     {open?v.groups.map(g=><div key={g.title+g.bomName} className="cy-out-stock-group">
      <h3>{g.title}{g.bomName?<span>{g.bomName}</span>:null}{g.capacity!==null?<em className={g.shortage?"is-short":undefined}>{g.shortage?"料件不足，需補料":"現有料件還能做約 "+g.capacity+" "+(g.outputUnit??"")}</em>:null}</h3>
      <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="委外料件庫存"><colgroup><col span={5}/><col style={{width:rowActionsWidth(2)}}/></colgroup><thead><tr><th>品號</th><th>料件</th><th>剩餘（相對上次補料後）</th><th className="is-number">現有</th><th className="is-number">補料後</th><th className="is-center">操作</th></tr></thead><tbody>
       {g.items.filter(r=>matchStock(v.contractorName,r)).map(r=><tr key={r.itemId}><td data-label="品號" className="cy-mono">{r.itemNo}</td><td data-label="料件" data-priority="title">{r.itemName}</td>
        <td data-label="剩餘"><StockGauge quantity={r.quantity} baseline={r.baseline} percentage={r.percentage} tone={r.tone}/></td>
        <td data-label="現有" className={"is-number"+(Number(r.quantity)<0?" cy-op-negative":"")}>{r.quantity} {r.unit}</td><td data-label="補料後" className="is-number">{r.baseline} {r.unit}</td>
        <td data-label="操作" className="is-center"><RowActions>
         <IconButton variant="table" icon={Icons.edit} label="盤點調整" tooltip="盤點調整" disabled={busy} onClick={()=>void beginStock("adjust",v.contractorId,r.itemId)}/>
         <IconButton variant="table" icon={Icons.back} label="退料" disabled={busy} onClick={()=>void beginStock("return",v.contractorId,r.itemId)}/>
        </RowActions></td></tr>)}
      </tbody></table></div>
     </div>):null}
    </section>;})}
   {!visibleStock.length?<p className="cy-op-empty">{stockGroups.length?"沒有符合條件的庫存。":"目前沒有協力廠商持有料件。"}</p>:null}
  </section>:null}

  {tab==="statements"?<div className="cy-md cy-op-master-detail" data-pane={statementPane.pane}>
    <section className="cy-op-panel cy-md-list" aria-label="對帳單清單">
     {compact?<DataViewToolbar searchValue="" onSearchChange={()=>{}} filters={<>{statementVendorFilter}{statementFilter}</>} activeFilterCount={(statementStatus?1:0)+(statementContractor?1:0)}
       actions={<button type="button" className="cy-op-button primary" disabled={busy} onClick={()=>begin("statement-create")}>＋ 建立對帳單</button>}
       resultSummary={"共 "+shownStatements.length+" 筆"}/>
     :<div className="cy-md-toolbar">
       <div className="cy-md-toolbar-lead"><button type="button" className="cy-op-button primary" disabled={busy} onClick={()=>begin("statement-create")}>＋ 建立對帳單</button></div>
       {statementVendorFilter}{statementFilter}
       <div className="cy-md-count">共 {shownStatements.length} 筆</div>
     </div>}
     <div className="cy-op-list">
      {shownStatements.map(row=>{const when=row.period_month?row.period_month.replace("-","/")+" 月結":formatDate(row.statement_date)+" 單次";
       return compact?<ListRow key={row.id} title={row.contractor_name} subtitle={when+" · NT$ "+money(row.total_amount)} trailing={chip(statementState(row))}
         selected={row.id===statementId} onClick={()=>{setStatementId(row.id);statementPane.open();}}/>
       :<button type="button" key={row.id} className={"cy-op-list-row cy-status-row"+(row.id===statementId?" active":"")}
         aria-current={row.id===statementId?"true":undefined} onClick={()=>{setStatementId(row.id);statementPane.open();}}>
         <strong>{row.contractor_name}</strong><span>{when} · NT$ {money(row.total_amount)}</span>{chip(statementState(row))}
       </button>;})}
      {!shownStatements.length?<div className="cy-op-empty">{statements.length?"沒有符合條件的對帳單。":"尚無對帳單。"}</div>:null}
     </div>
    </section>
    <section className="cy-op-panel cy-md-detail"><MasterDetailBack label="對帳單清單" onBack={()=>statementPane.close()} disabled={busy}/>{statement?<div>
      <div className="cy-record-header"><div><h2>{statement.contractor_name} {chip(statementState(statement))}</h2><p>{statement.period_month?statement.period_month.replace("-","/")+" 月結":"單次對帳"} · 對帳日期 {formatDate(statement.statement_date)}</p></div>
      <div className="cy-record-actions">{statement.status_code==="draft"?<>
        {button("修改單價與費用",()=>begin("statement-edit"),busy)}
        {button("確認對帳",()=>void run(()=>flowApi.confirmStatement(statement.id,statement.revision)),busy,true)}
        {button("刪除草稿",()=>void confirmRun("刪除對帳單草稿","刪除後，這些交貨明細會回到未對帳。","刪除",()=>flowApi.deleteStatement(statement.id,statement.revision),()=>{setStatementId(null);statementPane.close();}),busy)}
      </>:<>
        {button("＋ 付款",()=>begin("payment"),busy,true)}
        {statement.payments.length===0?button("取消確認",()=>void confirmRun("取消確認對帳","對帳單會回到草稿，可以再修改單價與費用。","取消確認",()=>flowApi.unconfirmStatement(statement.id,statement.revision)),busy):null}
      </>}</div></div>
      <RecordSheet label="對帳單表頭" editing={false} rows={[{columns:"2fr 1fr 1fr",cells:[
       {label:"廠商",view:statement.contractor_name},{label:"對帳日期",view:formatDate(statement.statement_date)},{label:"對帳月份",view:statement.period_month?statement.period_month.replace("-","/"):"單次"}
      ]}]}/>
      <div className="cy-op-subsection"><h3>對帳明細</h3><div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table">
       <thead><tr><th>入庫日</th><th>入庫單</th><th>代工單</th><th>成品</th><th className="is-number">數量</th><th className="is-number">單價</th><th className="is-number">金額</th></tr></thead>
       <tbody>{statement.lines.map(l=><tr key={l.id}><td data-label="入庫日" className="cy-nowrap">{formatDate(l.stock_in_date)}</td><td data-label="入庫單" className="cy-mono cy-nowrap">{l.stock_in_ref}</td><td data-label="代工單" className="cy-mono">{l.outsourcing_ref}</td>
        <td data-label="成品" data-priority="title">{l.item_no} {l.item_name}</td><td data-label="數量" className="is-number">{number(l.quantity)} {l.pricing_unit}</td>
        <td data-label="單價" className="is-number">{l.unit_price==null?"待填":formatScaled4(l.unit_price)}</td><td data-label="金額" className="is-number cy-nowrap">{money(l.amount)}</td></tr>)}
        {statement.adjustments.map(a=><tr key={"a"+a.id} className={"cy-out-adjust"+(a.source_stock_in_item_id?" is-deduction":"")}><td data-label={a.source_stock_in_item_id?"扣款":"其他費用／折讓"} colSpan={6}>{a.source_stock_in_item_id?<StatusChip tone="danger">扣款</StatusChip>:null} {a.description}</td><td data-label="金額" className="is-number cy-nowrap">{money(a.amount)}</td></tr>)}
        <tr className="cy-out-total"><td colSpan={6}>合計（元以下四捨五入）</td><td className="is-number">NT$ {money(statement.total_amount)}</td></tr>
       </tbody></table></div></div>
      <div className="cy-op-subsection"><h3>付款紀錄 <span className="cy-out-paid">已付 NT$ {money(statement.paid_amount)}／應付 NT$ {money(statement.total_amount)}</span></h3>
       {statement.payments.length?<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="付款紀錄"><colgroup><col span={4}/><col style={{width:rowActionsWidth(1)}}/></colgroup><thead><tr><th>付款日</th><th>方式</th><th className="is-number">金額</th><th>備註</th><th className="is-center">操作</th></tr></thead><tbody>
       {statement.payments.map(p=><tr key={p.id}><td data-label="付款日">{formatDate(p.payment_date)}</td><td data-label="方式">{({cash:"現金",transfer:"匯款",cheque:"支票",other:"其他"} as Record<string,string>)[p.method]}</td>
        <td data-label="金額" className="is-number cy-nowrap">{money(p.amount)}</td><td data-label="備註">{p.note}</td><td data-label="操作" className="is-center"><RowActions><IconButton variant="table" icon={Icons.remove} tone="danger" label="刪除付款紀錄" disabled={busy} onClick={()=>void confirmRun("刪除付款紀錄","確定刪除這筆付款？","刪除",()=>flowApi.deletePayment(statement.id,p.id,statement.revision))}/></RowActions></td></tr>)}
       </tbody></table></div>:<p className="cy-op-empty">{statement.status_code==="draft"?"確認對帳後才能登記付款。":"尚無付款。"}</p>}</div>
    </div>:<MasterDetailEmpty title="尚未選擇對帳單" hint="從左邊選一張對帳單，或按「＋ 建立對帳單」。"/>}</section>
   </div>:null}

  {tab==="master"?<div className="cy-out-master">
   <SegmentedControl label="基本資料" value={masterSection} disabled={masterEditing} options={[{value:"contractors",label:"協力廠商與單價"},{value:"boms",label:"材料清單 BOM"}]} onChange={setMasterSection}/>
   {masterSection==="contractors"?<ContractorWorkspace contractors={contractors} onChanged={reload} onEditingChange={setMasterEditing} notify={setMessage} reportError={setError}/>
    :<BomWorkspace boms={boms} onChanged={reload} onEditingChange={setMasterEditing} notify={setMessage} reportError={setError}/>}
  </div>:null}

  <Dialog open={action!==null} title={{
    issue:"新增發料",inspection:inspection?.id?"修改收回驗收":"收回驗收","stock-in":"入庫","stock-in-view":"入庫單明細",return:"退料",adjust:"盤點調整","statement-create":"建立對帳單",
    "statement-edit":"修改對帳單",payment:"登記付款",close:"結案","stock-history":"庫存異動紀錄"
  }[action??"issue"]??"異動紀錄"} size={action==="close"?"small":action==="payment"||action==="statement-edit"?"medium":"large"} showCloseButton={false} dismissible={!busy} onClose={()=>setAction(null)}
   footer={<div className="cy-dialog-action-row">
    <button type="button" className="cy-op-button" disabled={busy} onClick={()=>setAction(null)}>{action==="stock-history"||action==="stock-in-view"?"關閉":"取消"}</button>
    {action==="stock-in-view"?(()=>{const view=order?.stockIns.find(x=>x.id===viewStockInId);return view&&!view.cancelled_at&&!order?.closed_at&&!view.items.some(i=>i.statement_status==="confirmed"||i.statement_status==="paid")
     ?<button type="button" className="cy-op-button danger" disabled={busy} onClick={()=>{const target=view;setAction(null);void confirmRun("取消入庫單","會把這張入庫單依 BOM 扣的料加回廠商庫存；尚未確認的對帳單明細與扣款會一併移除。","取消入庫單",()=>flowApi.cancelStockIn(order!.id,target.id,order!.revision));}}>取消入庫單</button>:null;})():null}
    {action!=="stock-history"&&action!=="stock-in-view"?<button type="submit" form={actionFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy||undefined}>{({issue:"確認發料",inspection:inspection?.id?"儲存修改":"儲存驗收","stock-in":"建立入庫單",return:"確認退料",adjust:"確認調整","statement-create":"建立對帳單","statement-edit":"儲存",payment:"登記付款",close:"結案"} as Record<string,string>)[action??""]??"確認"}</button>:null}
   </div>}>
   <form id={actionFormId} onKeyDown={enterAdvancesFields} onSubmit={e=>void submitAction(e)}>
    {action==="issue"||action==="return"||action==="adjust"||action==="payment"||action==="statement-create"?<Grid label="日期資料" headers={["日期","備註"]}>
      <Cell label="日期"><DateInput value={entryDate} onChange={setEntryDate}/></Cell>
      <Cell label="備註"><input className="cy-sheet-input" value={entryNote} onChange={e=>setEntryNote(e.target.value)}/></Cell>
     </Grid>:null}
    {action==="issue"||action==="return"||action==="adjust"?<>
     {action==="adjust"?<Grid label="調整設定" headers={["調整原因","數量方式"]}>
      <Cell label="調整原因"><select className="cy-sheet-input" value={stockReason} onChange={e=>setStockReason(e.target.value)}>
       {["損耗","盤點差異","其他"].map(s=><option key={s}>{s}</option>)}</select></Cell>
      <Cell label="數量方式"><select className="cy-sheet-input" value={stockActual?"actual":"delta"} onChange={e=>setStockActual(e.target.value==="actual")}>
       <option value="actual">實際數量</option><option value="delta">增減量</option></select></Cell>
     </Grid>:null}
     {action!=="issue"?<Grid label="代工庫存廠商" headers={["協力廠商"]}><Cell label="協力廠商"><select className="cy-sheet-input" value={stockContractor??""} onChange={e=>setStockContractor(Number(e.target.value)||null)}>
      <option value="">選擇廠商</option>{contractors.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></Cell></Grid>:null}
     <RecordRows title="料件" editing columns={materialColumns} rows={materials} rowKey={m=>m.key} onInsert={i=>setMaterials(m=>[...m.slice(0,i+1),newMaterial(),...m.slice(i+1)])} onRemove={i=>setMaterials(m=>m.filter((_,j)=>j!==i))}/>
    </>:null}
    {action==="inspection"&&inspection?<InspectionBody draft={inspection} setDraft={setInspection} busy={busy}/>:null}
    {action==="stock-in"&&stockInDraft?<StockInBody draft={stockInDraft} setDraft={setStockInDraft} boms={boms} preview={preview}/>:null}
    {action==="stock-in-view"&&order?(()=>{const view=order.stockIns.find(x=>x.id===viewStockInId);return view?<StockInView stockIn={view} order={order}/>:null;})():null}
    {action==="stock-history"?<div className="cy-op-subsection">
      <div className="cy-op-toolbar"><Field label="協力廠商">
        <select id="stock-history-contractor" className="cy-op-input" value={stockContractor??""} onChange={e=>setStockContractor(Number(e.target.value)||null)}>
          <option value="">全部廠商</option>{contractors.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}
        </select></Field></div>
      <h3>料件異動紀錄</h3>
      <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr>
        <th>日期</th><th>廠商</th><th>料件</th><th>類型</th><th>增減量</th><th>異動後庫存</th><th>原因／來源單號</th><th>操作人</th>
      </tr></thead><tbody>
        {stockHistory.map((m,i)=><tr key={Number(m.id??i)}>
          <td data-label="日期" className="cy-nowrap">{String(m.occurred_at??"")}</td><td data-label="廠商">{String(m.contractor_name??"")}</td>
          <td data-priority="title">{String(m.item_no??"")} {String(m.item_name??"")}</td>
          <td data-label="類型">{({issue:"發料",consumption:"BOM 扣料",return:"退料",adjust:"盤點調整",reversal:"沖銷"} as Record<string,string>)[String(m.movement_type)]??String(m.movement_type)}</td>
          <td data-label="增減量">{number(Number(m.quantity_delta??0))}</td>
          <td data-label="異動後庫存" className={Number(m.balance_after)<0?"cy-op-negative":undefined}>{number(Number(m.balance_after??0))}</td>
          <td data-label="原因／來源單號" data-priority="wide">{[m.reason,m.source_order_ref].filter(Boolean).map(String).join(" · ")||"—"}</td>
          <td data-label="操作人">{String(m.operator_name??m.operator_employee_id??"")}</td>
        </tr>)}
      </tbody></table></div>
      {stockHistory.length===0?<p>目前沒有異動紀錄。</p>:null}
    </div>:null}
    {action==="statement-create"?<><Grid label="對帳方式" headers={["協力廠商","選取方式"]}>
      <Cell label="協力廠商"><select className="cy-sheet-input" value={statementVendor??""} onChange={e=>{const id=Number(e.target.value)||null;setStatementVendor(id);setStatementMode(contractors.find(c=>c.id===id)?.billingMethod==="monthly"?"month":"selection");}}>
       <option value="">請選擇</option>{contractors.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></Cell>
      <Cell label="選取方式"><select className="cy-sheet-input" value={statementMode} onChange={e=>setStatementMode(e.target.value as "month"|"selection")}><option value="month">依月份</option><option value="selection">勾選入庫明細</option></select></Cell>
     </Grid>{statementMode==="month"?<Grid label="結算月份" headers={["月份"]}><Cell label="月份"><DateInput precision="month" value={statementMonth} onChange={setStatementMonth}/></Cell></Grid>:null}<h3>未對帳入庫明細</h3>
     <table className="cy-op-table cy-rt"><thead><tr><th>選取</th><th>入庫日</th><th>入庫單</th><th>代工單</th><th>成品</th><th className="is-number">數量</th><th className="is-number">扣款</th></tr></thead><tbody>
      {unbilled.map(r=><tr key={r.stock_in_item_id}><td data-label="選取"><input type="checkbox" aria-label={`選取 ${r.stock_in_ref} ${r.item_name}`} checked={selectedUnbilled.includes(r.stock_in_item_id)} onChange={e=>setSelectedUnbilled(ids=>e.target.checked?[...ids,r.stock_in_item_id]:ids.filter(id=>id!==r.stock_in_item_id))}/></td>
       <td data-label="入庫日" className="cy-nowrap">{r.stock_in_date}</td><td data-label="入庫單" className="cy-mono cy-nowrap">{r.stock_in_ref}</td><td data-label="代工單" className="cy-mono">{r.outsourcing_ref}</td><td data-priority="title">{r.item_name}</td>
       <td data-label="數量" className="is-number">{number(r.quantity)} {r.unit}</td><td data-label="扣款" className="is-number">{r.deduction_amount>0?"−"+money(r.deduction_amount):"0"}</td></tr>)}
      {!unbilled.length?<tr><td colSpan={7}>沒有可對帳的入庫明細。</td></tr>:null}
     </tbody></table></>:null}
    {action==="statement-edit"&&statement?<><h3>修改單價</h3><EntryTable label="對帳單價"><thead><tr><th scope="col">成品</th><th scope="col">單價</th></tr></thead><tbody>
     {statement.lines.map(l=><tr key={l.id}><td>{l.item_name}</td><Cell label={l.item_name+" 單價"}><input className="cy-sheet-input" inputMode="decimal" value={priceRows.find(r=>r.id===l.id)?.unitPrice??""} onChange={e=>setPriceRows(rows=>rows.map(r=>r.id===l.id?{...r,unitPrice:e.target.value}:r))}/></Cell></tr>)}
    </tbody></EntryTable>
     <h3>其他費用／折讓</h3>{adjustments.map((a,i)=><Grid key={a.key} label={a.source?"自動扣款":"費用或折讓"} headers={[a.source?"扣款說明":"說明","金額（可負數）"]}>
      <Cell label={a.source?"扣款說明":"說明"}><input className="cy-sheet-input" value={a.description} onChange={e=>setAdjustments(rows=>rows.map((r,j)=>i===j?{...r,description:e.target.value}:r))}/></Cell>
      <Cell label="金額"><input className="cy-sheet-input" inputMode="decimal" value={a.amount} onChange={e=>setAdjustments(rows=>rows.map((r,j)=>i===j?{...r,amount:e.target.value}:r))}/></Cell>
     </Grid>)}{button("＋ 其他費用／折讓",()=>setAdjustments(a=>[...a,{key:++nextKey,description:"",amount:"0",source:null}]),busy)}
    </>:null}
    {action==="payment"?<Grid label="付款" headers={["付款方式","金額"]}>
     <Cell label="付款方式"><select className="cy-sheet-input" value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}>
       <option value="cash">現金</option><option value="transfer">匯款</option><option value="cheque">支票</option><option value="other">其他</option></select></Cell>
     <Cell label="金額"><input className="cy-sheet-input" inputMode="decimal" value={paymentAmount} onChange={e=>setPaymentAmount(e.target.value)}/></Cell>
    </Grid>:null}
    {action==="close"?<Grid label="結案原因" headers={["原因"]}><Cell label="原因"><input className="cy-sheet-input" required value={entryNote} onChange={e=>setEntryNote(e.target.value)}/></Cell></Grid>:null}
   </form>
  </Dialog>
 </div>;
}
