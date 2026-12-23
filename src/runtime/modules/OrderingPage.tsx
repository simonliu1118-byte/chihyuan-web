import {useRowReorder} from "../../ui/actions/useRowReorder";
import { DateInput } from "../../ui/forms/DateInput";
import {OpenOnlyToggle} from "../../ui/data/OpenOnlyToggle";
import {Field,FormSection} from "../../ui/forms/Field";
import {OrderingReceiptDialog,type ReceiptSubmission} from "./OrderingReceiptDialog";
import {batchFormRows,type ReceiptFormRow} from "../../../shared/ordering-receipt-form";
import {useContext,useEffect,useMemo,useRef,useState,type FormEvent} from "react";
import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {apiRequest,ApiClientError} from "../../api/client";
import {MasterDetailBack,MasterDetailEmpty,useMasterDetailPane} from "../../ui/layout/MasterDetail";
import {StatusFilter} from "../../ui/data/StatusFilter";
import {StatusChip} from "../../ui/primitives/StatusChip";
import type {StatusTone} from "./status-flow";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {Dialog} from "../../ui/overlays/Dialog";
import {SidePanel} from "../../ui/overlays/SidePanel";
import {StatusToggle} from "../../ui/forms/StatusToggle";
import {RowActions,RowTextButton,rowActionsWidth} from "../../ui/actions/RowActions";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RestockAssist} from "./RestockAssist";
import {ErpPageVisibleContext,recentJobs,runningStatus,useErpJob} from "./useErpJob";
import {Loading} from "../../ui/feedback/Loading";
import {OrderingSourcePicker} from "../../ui/OrderingSourcePicker";
import {FeedbackBanner,useFeedbackMessage} from "../../ui/feedback/FeedbackProvider";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {OrderingGrid,type GridLine,type OrderingGridEditor,type OrderingGridState} from "../../ui/OrderingGrid";
import {useUnsavedChangesGuard} from "../../ui/foundation/useUnsavedChangesGuard";
import {ModuleSections} from "../../ui/mobile/ModuleSections";
import {ListRow} from "../../ui/mobile/ListRow";
import {ActionBar} from "../../ui/mobile/ActionBar";
import {OverflowMenu} from "../../ui/mobile/OverflowMenu";
import {DataViewToolbar} from "../../ui/data/DataViewToolbar";
import {SegmentedControl} from "../../ui/primitives/SegmentedControl";
import {CnPurchasePanel,type CnOrder} from "./CnPurchasePanel";
import {OrderingLinePhoto} from "./OrderingLinePhoto";
import {orderSheet} from "../../../shared/ordering-export";
import "./erp-item-query.css";
import {buildXlsx} from "../../../shared/xlsx-writer";
import {downloadExcelFile,shareExcelFile,XLSX_MIME} from "./ordering-file-share";
import {CLOSED_AS_LABELS,parseQuantity,receiptItemBrief,type OrderingClosedAs,type OrderingReceipt} from "../../../shared/ordering";
/** Older 指定結案 records stored the raw code ("洞巾 OTHER") or the earlier word 結掉; show them like new ones ("洞巾 指定結案：其他"). */
/** 新增到貨 already shows in 到貨紀錄 with who/when; 修改紀錄 keeps edits, deletions and 指定結案 only. */
const editRevisions=<T extends {summary:string}>(rows:readonly T[])=>rows.filter(x=>!x.summary.startsWith("到貨 "));
export const revisionSummary=(summary:string)=>summary.replace(/ (SHORTAGE|CANCELLED|OTHER)$/,(_,code:OrderingClosedAs)=>" 指定結案："+CLOSED_AS_LABELS[code]).replace(/ 結掉：/g," 指定結案：");
import {createOrderingWriteQueue,orderingTaipeiDateTime,exportFileName,pickDraft,ORDERING_STATUS_LABELS,orderingSections,type OrderingOrder,type OrderingSource,type OrderingPendingLine,type OrderingListRow,type OrderingSection} from "../../../shared/ordering";
const ROOT="/api/business/ordering";
const nowDate=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const displayDate=(value:string|null|undefined)=>orderingTaipeiDateTime(value)?.date??"";
const displayTime=(value:string|null|undefined)=>{const p=orderingTaipeiDateTime(value);return p?p.date+" "+p.time:""};
const errorOf=(e:unknown)=>e instanceof ApiClientError&&e.code==="ORDERING_VERSION_CONFLICT"?"已被其他人修改，請重新載入":e instanceof ApiClientError&&["ORDERING_RECEIPT_CONFIRMATION_REQUIRED","ORDERING_UNAVAILABLE"].includes(e.code)?e.message+(e.requestId?"（請求編號："+e.requestId+"）":""):e instanceof Error?e.message:"叫貨操作失敗";
type DisplayOrder=OrderingOrder&{storedStatus:"DRAFT"|"SENT"|"VOID";savedLineId?:number};
type VendorStatus={sourceId:number;draft:boolean;sent:boolean;partial:boolean};
const VENDOR_DOTS=[["draft","neutral","有草稿"],["sent","info","已送出待到貨"],["partial","warning","部分到貨"]] as const;
function VendorDots({status}:{status?:VendorStatus}){
 const shown=VENDOR_DOTS.filter(([key])=>status?.[key]);
 return shown.length?<span className="cy-ordering-vendor-dots" title={shown.map(([,,label])=>label).join("、")}>
  {shown.map(([key,tone,label])=><span key={key} className="cy-status-dot" data-tone={tone} aria-label={label} role="img"/>)}</span>:null;
}
type ReviseLine=GridLine&{received:number;quantity:number|null};
/** A sent order being changed in edit mode: kept locally (no autosave) and sent in one save. */
type Revision={orderId:number;lines:ReviseLine[];note:string;deleted:number[];added:Set<number>};
// Local ids for rows added in edit mode sit above any server id (server ids are below 2^52).
let localLineId=Number.MAX_SAFE_INTEGER;
const REVISE_FIELDS=["sortOrder","section","itemCode","itemName","vendorItemCode","vendorItemName","spec","publisher","author","quantityText","unit","note"] as const;
const revisePayload=(l:ReviseLine)=>Object.fromEntries(REVISE_FIELDS.map(f=>[f,f==="vendorItemName"&&l.vendorNameFollows?"":String(l[f]??"")]));
function applyRevise(line:ReviseLine,patch:Partial<GridLine>):ReviseLine{
 // A new row's first save carries the whole row with id 0; the local id must survive it.
 const {id:_id,...fields}=patch;
 const next={...line,...fields} as ReviseLine;
 if("vendorItemName" in patch){const own=String(patch.vendorItemName??"").trim();next.vendorNameFollows=!own;next.vendorItemName=own||next.itemName}
 else if(next.vendorNameFollows!==false)next.vendorItemName=next.itemName;
 next.quantity=parseQuantity(next.quantityText).quantity;
 return next;
}
const STATUS_TONE:Record<string,StatusTone>={DRAFT:"neutral",SENT:"info",PARTIAL:"warning",CLOSED:"success",VOID:"danger"};
const call=<T,>(path:string,method="GET",json?:unknown)=>apiRequest<T>(ROOT+path,{method,json});
function OrderingSaveStatus({states}: {states:OrderingGridState[]}){
 const state=states.some(s=>s.saving)?"saving":states.some(s=>s.failed)?"failed":states.some(s=>s.dirty)?"dirty":"saved";
 return <span className="cy-ordering-save-state" data-state={state} role="status" aria-live="polite">
  {state==="saving"?"儲存中":state==="failed"?"儲存失敗":state==="dirty"?"尚未儲存":"已儲存"}
  <span className="cy-loading-spinner cy-ordering-save-spinner" data-idle={state!=="saving"||undefined} aria-hidden="true"/>
 </span>;
}
/** 未到貨明細 by 叫貨單 (user 2026-10-27: one collapsible card per order), in the list's order. */
interface PendingOrder {orderId:number;version:number;sentAt:string;orderDate:string;lines:OrderingPendingLine[]}
interface PendingSource {sourceId:number;sourceName:string;latest:string;orders:PendingOrder[];lineCount:number}
/** 未到貨 grouped by 叫貨來源 (user 2026-11-30): groups by their most recent send, orders newest first. */
function pendingBySource(lines: readonly OrderingPendingLine[]): PendingSource[] {
 const orders=new Map<number,PendingOrder>();
 for(const line of lines){const sentAt=line.sentAt??line.orderDate;const order=orders.get(line.orderId)??{orderId:line.orderId,version:line.orderVersion,sentAt,orderDate:line.orderDate,lines:[]};order.lines.push(line);orders.set(line.orderId,order)}
 const sources=new Map<number,PendingSource>();
 for(const order of orders.values()){const first=order.lines[0];const group=sources.get(first.sourceId)??{sourceId:first.sourceId,sourceName:first.sourceName,latest:"",orders:[],lineCount:0};
  group.orders.push(order);group.lineCount+=order.lines.length;if(order.sentAt>group.latest)group.latest=order.sentAt;sources.set(first.sourceId,group)}
 const groups=[...sources.values()];
 for(const g of groups)g.orders.sort((x,y)=>y.sentAt.localeCompare(x.sentAt)||y.orderId-x.orderId);
 return groups.sort((x,y)=>y.latest.localeCompare(x.latest)||x.sourceName.localeCompare(y.sourceName));
}

/** The rows of one order's 登記到貨 (or, with a receipt id, 修改到貨): lines still waiting plus the ones this receipt holds. */
function receiptRows(order:DisplayOrder,receiptId?:number):ReceiptFormRow[]{
 const own=receiptId?order.receipts.find(r=>r.id===receiptId):undefined;
 return order.lines.flatMap((l):ReceiptFormRow[]=>{
  if(l.quantity===null)return [];
  const mine=own?.lines.find(x=>x.lineId===l.id)?.quantity??0;
  if(receiptId?!(mine>0||(!l.closedAs&&l.received<l.quantity)):(l.closedAs||l.received>=l.quantity))return [];
  const remaining=receiptId?(l.closedAs?mine:l.quantity-l.received+mine):l.quantity-l.received;
  return [{key:"L"+l.id,itemCode:l.itemCode,itemName:l.itemName,vendorItemCode:l.vendorItemCode,vendorItemName:l.vendorItemName,unit:l.unit,
   lines:[{lineId:l.id,orderId:order.id,label:"",ordered:l.quantity,received:l.received,remaining,initial:receiptId&&mine>0?mine:undefined}]}];
 });
}

export const ORDERING_OPEN_RESTOCK_EVENT="cy-ordering-open-restock";
function OrderingRestockDrawer({open,onClose,canQueryItem}:{open:boolean;onClose:()=>void;canQueryItem:boolean}){
 const pageVisible=useContext(ErpPageVisibleContext);
 // The last 進貨輔助 result is one large stored JSON. Loading it whenever 叫貨 opened held the database
 // up and made the first tab switch take 5–10 s (user 2026-11-03). Load it once the drawer opens, or
 // follow a query that is still running so its completion is still announced.
 const [armed,setArmed]=useState(false);
 useEffect(()=>{if(open)setArmed(true)},[open]);
 useEffect(()=>{let live=true;void recentJobs().then(jobs=>{const latest=jobs.find(j=>j.queryType==="RESTOCK");if(live&&latest&&runningStatus(latest.status))setArmed(true)});return()=>{live=false}},[]);
 return armed?<ErpPageVisibleContext.Provider value={open&&pageVisible}>
  <OrderingRestockJob open={open} onClose={onClose} canQueryItem={canQueryItem}/>
 </ErpPageVisibleContext.Provider>:null;
}
function OrderingRestockJob({open,onClose,canQueryItem}:{open:boolean;onClose:()=>void;canQueryItem:boolean}){
 const job=useErpJob({route:"ordering",key:"RESTOCK",label:"進貨輔助",types:["RESTOCK"]});
 return open?<SidePanel title="進貨輔助" width="auto" className="cy-restock-side" onClose={onClose}>
  <div className="cy-restock-panel"><RestockAssist job={job} canQueryItem={canQueryItem} canOrdering/></div>
 </SidePanel>:null;
}
export function OrderingPage({canRestock=false,canQueryItem=false,canCnPurchase=false}:{canRestock?:boolean;canQueryItem?:boolean;canCnPurchase?:boolean}={}){
 // 自訂中國貨採購 (user 2026-11-10): 「叫貨明細｜採購」 inside a sent 自訂中國貨 叫貨單.
 const [orderView_,setOrderView]=useState<"lines"|"purchase">("lines"),cnDirty=useRef(false);
 const [sources,setSources]=useState<OrderingSource[]>([]),[list,setList]=useState<OrderingListRow[]>([]),[pending,setPending]=useState<OrderingPendingLine[]>([]);
 const [tab,setTab]=useState<number|null>(null),[vendorAll,setVendorAll]=useState(false),[selected,setSelected]=useState<DisplayOrder|null>(null);
 const [openOnly,setOpenOnly]=useState(true);
 const [search,setSearch]=useState(""),[status,setStatus]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage,reportError,messageTone]=useFeedbackMessage<string|null>(null);
 const setError=(value:string)=>{if(value)reportError(value);else setMessage(null)};
 const setNotice=(value:string)=>setMessage(value);
 const queueRef=useRef(createOrderingWriteQueue());
 const cached=useRef(new Map<number,DisplayOrder>());
 const savedHeader=useRef(new Map<number,{date:string|null;note:string}>());
 const [headerDirty,setHeaderDirty]=useState({date:false,note:false});
 const [headerSaving,setHeaderSaving]=useState(0),[headerSaveFailed,setHeaderSaveFailed]=useState(false);
 const [sharingExcel,setSharingExcel]=useState(false);
 const headerDirtyRef=useRef({date:false,note:false});
 const headerEditRevisions=useRef({date:0,note:0});
 const [sourceForm,setSourceForm]=useState<{id?:number;kind:"GENERAL"|"VENDOR";name:string;conditions:string;paymentTerms:string;note:string;sortOrder?:number}|null>(null);
 const [sourceFilter,setSourceFilter]=useState("");
 const [manageSources,setManageSources]=useState(false);
 const [restockOpen,setRestockOpen]=useState(false);
 useEffect(()=>{
  const open=()=>{if(canRestock)setRestockOpen(true)};
  window.addEventListener(ORDERING_OPEN_RESTOCK_EVENT,open);
  return()=>window.removeEventListener(ORDERING_OPEN_RESTOCK_EVENT,open);
 },[canRestock]);
 const [receipt,setReceipt]=useState<{id:number;receiptId?:number;no:string;date:string;note:string}|null>(null);
 const [receiptSaving,setReceiptSaving]=useState(false),receiptSavingRef=useRef(false);
 type ReceiptForm=NonNullable<typeof receipt>;
 // 未到貨明細 grouped by 叫貨單; the cards a member folded stay folded while on the page.
 const [collapsedPending,setCollapsedPending]=useState<ReadonlySet<number>>(()=>new Set());
 const [focusOrder,setFocusOrder]=useState<number|null>(null),[batch,setBatch]=useState<PendingSource|null>(null),[batchBusy,setBatchBusy]=useState(false);
 const [closing,setClosing]=useState<{id:number;kind:"SHORTAGE"|"CANCELLED"|"OTHER";reason:string}|null>(null);
 const [receiptDetail,setReceiptDetail]=useState<number|null>(null);
 const [viewPending,setViewPending]=useState(true),[pendingLoading,setPendingLoading]=useState(true),[showHistory,setShowHistory]=useState(false),[drafts,setDrafts]=useState<OrderingListRow[]>([]);
 const [vendorQuery,setVendorQuery]=useState("");
 const [vendorStatus,setVendorStatus]=useState<Map<number,VendorStatus>>(new Map());
 const [vendorSelected,setVendorSelected]=useState<number|null>(null);
 const [vendorTabOrder,setVendorTabOrder]=useState<number[]>([]);
 const vendorDragging=useRef<number|null>(null);
 const [hiddenSourcesOpen,setHiddenSourcesOpen]=useState(false);
 const pane=useMasterDetailPane(),{confirm,confirmationDialog}=useConfirmation();
 const compact=useCompactLayout();
 // Mobile layout uses the same source and order owners as desktop.
 const [mobileListMode,setMobileListMode]=useState<"drafts"|"history">("history");
 const [mobileSourceSearch,setMobileSourceSearch]=useState("");

 const editors=useRef(new Map<string,OrderingGridEditor>());
 const bindings=useRef(new Map<string,{onRegister:(editor:OrderingGridEditor|null)=>void;onStateChange:(state:OrderingGridState)=>void}>());
 const [editorStates,setEditorStates]=useState<Record<string,OrderingGridState>>({});
 const loadSequence=useRef(0);
 const [revising,setRevisingState]=useState<Revision|null>(null),revisingRef=useRef<Revision|null>(null);
 const setRevising=(next:Revision|null)=>{revisingRef.current=next;setRevisingState(next)};
 const reviseChanged=(r:Revision|null)=>{if(!r)return false;const order=cached.current.get(r.orderId);if(!order)return true;
  return r.deleted.length>0||r.added.size>0||r.note!==order.note||r.lines.some(l=>{const o=order.lines.find(x=>x.id===l.id);return !o||JSON.stringify(revisePayload(l))!==JSON.stringify(revisePayload({...o,received:o.received}))})};
 useUnsavedChangesGuard({active:Object.values(editorStates).some(s=>s.dirty)||headerDirty.date||headerDirty.note||reviseChanged(revising),
  blocked:Object.values(editorStates).some(s=>s.saving),message:"叫貨資料尚未儲存，確定離開？"});
 function gridBindings(key:string){
  if(!bindings.current.has(key))bindings.current.set(key,{
   onRegister(editor){if(editor)editors.current.set(key,editor);else{editors.current.delete(key);setEditorStates(prev=>{if(!prev[key])return prev;const next={...prev};delete next[key];return next})}},
   onStateChange(state){setEditorStates(prev=>prev[key]?.dirty===state.dirty&&prev[key]?.saving===state.saving&&prev[key]?.failed===state.failed?prev:{...prev,[key]:state});if(state.dirty)setMessage(null)},
  });
  return bindings.current.get(key)!;
 }
 async function prepareSwitch(){
  if(cnDirty.current){
   if(!await confirm({title:"採購尚未儲存",description:"採購的修改還沒儲存。繼續切換會放棄這些修改。",confirmLabel:"放棄修改並切換",cancelLabel:"留下繼續編輯",confirmTone:"danger"}))return false;
   cnDirty.current=false;setOrderView("lines");
  }
  if(revisingRef.current){
   await Promise.all([...editors.current.values()].map(e=>e.flush()));
   if(reviseChanged(revisingRef.current)&&!await confirm({title:"修改尚未儲存",description:"已送出叫貨單的修改還沒儲存。繼續切換會放棄這些修改。",confirmLabel:"放棄修改並切換",cancelLabel:"留下繼續編輯",confirmTone:"danger"}))return false;
   editors.current.forEach(e=>e.discard());setRevising(null);
  }
  const okay=(await Promise.all([...editors.current.values()].map(e=>e.flush()))).every(Boolean);
  if(headerDirtyRef.current.date)await saveHeader("date");if(headerDirtyRef.current.note)await saveHeader("note");
  if(okay&&!headerDirtyRef.current.date&&!headerDirtyRef.current.note)return true;
  const discard=await confirm({title:"叫貨資料尚未儲存",description:"仍有未填完整或儲存失敗的內容。繼續切換會放棄這些輸入，是否留在這裡補齊或重試？",confirmLabel:"放棄輸入並切換",cancelLabel:"留下繼續編輯",confirmTone:"danger"});
  if(discard){editors.current.forEach(e=>e.discard());headerDirtyRef.current={date:false,note:false};setHeaderDirty({date:false,note:false})}
  return discard;
 }
 async function showMobileList(mode:"drafts"|"history"){
  if(!await prepareSwitch())return;
  setMobileListMode(mode);setViewPending(false);pane.close();
 }
 async function backToMobileList(){
  if(!await prepareSwitch())return;
  setMobileListMode(selected?.storedStatus==="DRAFT"?"drafts":"history");pane.close();
 }
 const source=sources.find(x=>x.id===tab);
 const active=sources.filter(x=>x.isActive),vendors=active.filter(x=>x.kind==="VENDOR");
 // The history list keeps the filters the user typed; drafts are never listed there.
 const listQuery=useRef("history=1");
 async function refreshLists(){const [b,c]=await Promise.all([call<OrderingListRow[]>("/orders?"+listQuery.current),call<OrderingPendingLine[]>("/pending")]);setList(b);setPending(c);void refreshVendorStatus()}
 async function refreshVendorStatus(){try{setVendorStatus(new Map((await call<VendorStatus[]>("/vendors/status")).map(x=>[x.sourceId,x])))}catch{/* Dots are a hint only; the tabs work without them. */}}
 async function refresh(){await Promise.all([
  call<OrderingSource[]>("/sources").then(setSources),
  call<number[]>("/preferences/vendors").then(setVendorTabOrder),
  call<OrderingPendingLine[]>("/pending").then(setPending).finally(()=>setPendingLoading(false)),
 ])}
 useEffect(()=>{void refresh().catch(e=>setError(errorOf(e)))},[]);
 // The page stays mounted while another module is open (so the restock job lives on); coming back
 // re-reads sources, lists and the open order, unless the user is in the middle of an edit.
 const pageVisible=useContext(ErpPageVisibleContext),wasVisible=useRef(pageVisible);
 useEffect(()=>{
  const back=pageVisible&&!wasVisible.current;wasVisible.current=pageVisible;if(!back)return;
  void refresh().then(refreshLists).catch(e=>setError(errorOf(e)));
  const open=selected;
  const sequence=loadSequence.current;
  if(open&&!revisingRef.current&&!Object.values(editorStates).some(s=>s.dirty||s.saving)&&!headerDirtyRef.current.date&&!headerDirtyRef.current.note)
   void call<DisplayOrder>("/orders/"+open.id).then(x=>{if(sequence===loadSequence.current&&!revisingRef.current)showOrder(remember(x))}).catch(()=>{});
 },[pageVisible]);
 const remember=(x:DisplayOrder)=>{
   cached.current.set(x.id,x);savedHeader.current.set(x.id,{date:x.plannedSendDate,note:x.note});return x;
 };
 const enqueue=<T,>(key:string,job:()=>Promise<T>):Promise<T>=>queueRef.current.enqueue(key,job);
 const showOrder=(x:DisplayOrder)=>{setSelected(x);if(revisingRef.current?.orderId!==x.id)setRevising(null);setHeaderDirty({date:false,note:false});setHeaderSaveFailed(false);headerDirtyRef.current={date:false,note:false};return x};
 async function reloadOrder(id:number){if(!await prepareSwitch())return;const sequence=++loadSequence.current;setBusy(true);
  try{const x=remember(await call<DisplayOrder>("/orders/"+id));if(sequence!==loadSequence.current)return;
   if(x.storedStatus==="DRAFT"){
    const siblings=await call<OrderingListRow[]>("/orders?sourceId="+x.sourceId+"&status=DRAFT");
    if(sequence!==loadSequence.current)return;setDrafts(siblings);
   }
   setTab(x.sourceId);setViewPending(false);setVendorMode(x.sourceId,x.sourceKind==="VENDOR");pane.open();return showOrder(x);
  }finally{if(sequence===loadSequence.current)setBusy(false)}}
 async function openDraft(sourceId:number){
  if(!await prepareSwitch())return;
  const sequence=++loadSequence.current;
  // The tab switches at once and shows Loading (user 2026-11-03: from 未到貨 the old view stayed until the
  // data came back, so the first switch felt unanswered).
  setTab(sourceId);setVendorMode(sourceId,sources.find(x=>x.id===sourceId)?.kind==="VENDOR");setSelected(null);setViewPending(false);
  setBusy(true);setError("");try{
   // One request returns the drafts and the one to show; only a source without a draft needs a second (create).
   const open=await call<{drafts:OrderingListRow[];order:DisplayOrder|null}>("/drafts/open?sourceId="+sourceId);if(sequence!==loadSequence.current)return;setDrafts(open.drafts);
   const chosen=open.order;
   const x=chosen??await call<DisplayOrder>("/orders","POST",{sourceId});
   if(sequence!==loadSequence.current)return;showOrder(remember(x));
   if(!chosen)setDrafts([{...x}]);setViewPending(false);pane.open();
  }catch(e){if(sequence===loadSequence.current)setError(errorOf(e))}finally{if(sequence===loadSequence.current)setBusy(false)}
 }
 async function selectSource(s:OrderingSource){await openDraft(s.id)}
 async function createDraft(sourceId:number){
  if(!await prepareSwitch())return;
  const sequence=++loadSequence.current;setBusy(true);
  try{const x=remember(await call<DisplayOrder>("/orders","POST",{sourceId}));
   if(sequence!==loadSequence.current)return;setDrafts(prev=>[x,...prev]);
   showOrder(x);setViewPending(false);pane.open();
  }catch(e){setError(errorOf(e))}finally{if(sequence===loadSequence.current)setBusy(false)}
 }
 // 廠商 is a tab like the others: a vendor's draft opens right here, with the vendor strip above it.
 function setVendorMode(sourceId:number,vendor:boolean){setVendorAll(vendor);if(vendor)setVendorSelected(sourceId)}
 async function showVendors(){
  void refreshVendorStatus();
  const id=orderedVendors.some(v=>v.id===vendorSelected)?vendorSelected:orderedVendors[0]?.id;
  if(id){await openDraft(id);return}
  if(!await prepareSwitch())return;++loadSequence.current;setVendorAll(true);setSelected(null);setViewPending(false);pane.open();
 }
 async function showPending(){if(!await prepareSwitch())return;++loadSequence.current;setBusy(false);setViewPending(true);setVendorAll(false);setFocusOrder(null);pane.open()}
 /** 左邊清單: an order still waiting for goods is shown in place on the 未到貨 board (only its source
  *  expanded); a finished, voided or draft order opens as before. */
 async function openFromList(id:number){
  const line=pending.find(l=>l.orderId===id);
  if(!line)return void await reloadOrder(id);
  if(!await prepareSwitch())return;++loadSequence.current;setBusy(false);setViewPending(true);setVendorAll(false);pane.open();
  setCollapsedPending(new Set(pendingBySource(pending).filter(g=>g.sourceId!==line.sourceId).map(g=>g.sourceId)));
  setFocusOrder(id);
  requestAnimationFrame(()=>document.getElementById("cy-ordering-pending-"+id)?.scrollIntoView({block:"center",behavior:"smooth"}));
 }
 async function saveBatch(source:PendingSource,value:ReceiptSubmission){
  if(batchBusy)return;setBatchBusy(true);
  const orders=source.orders.filter(o=>value.lines.some(l=>l.orderId===o.orderId)).map(o=>({orderId:o.orderId,expectedVersion:o.version,lines:value.lines.filter(l=>l.orderId===o.orderId).map(l=>({lineId:l.lineId,quantity:l.quantity}))}));
  try{await call("/receipts/batch","POST",{erpPurchaseNo:value.no,receivedDate:value.date,note:value.note,orders});setBatch(null);setNotice("已登記到貨 341A-"+value.no+"（"+orders.length+" 張叫貨單）");await refreshLists()}
  catch(e){setError(errorOf(e))}finally{setBatchBusy(false)}
 }
 // Phone entry starts at 未到貨; desktop keeps its existing master/detail entry.
 useEffect(()=>{if(compact)void showPending()},[compact]);
 async function write(path:string,method:string,input:Record<string,unknown>,refreshId=selected?.id){
  const id=Number(/^\/orders\/(\d+)/.exec(path)?.[1]??refreshId);
  if(!Number.isSafeInteger(id))throw new Error("請先選擇單據");
  return enqueue("order:"+id,async()=>{
   const version=cached.current.get(id)?.version??selected?.version;
   try{
    const data=remember(await call<DisplayOrder>(path,method,{...input,expectedVersion:version}));
    setSelected(previous=>previous?.id===id?
     {...data,plannedSendDate:headerDirtyRef.current.date?previous.plannedSendDate:data.plannedSendDate,note:headerDirtyRef.current.note?previous.note:data.note}:previous);
    // A row commit never disables any editor or steals focus while the network is pending.
    if(method!=="PATCH"&&!path.endsWith("/lines"))setNotice("已儲存");
    if(path.endsWith("/send")||path.endsWith("/void")){
     void call<OrderingListRow[]>("/orders?sourceId="+data.sourceId+"&status=DRAFT").then(setDrafts).catch(e=>setError(errorOf(e)));
    }
    if(data.storedStatus!=="DRAFT")void refreshLists().catch(e=>setError(errorOf(e)));
    return data;
   }catch(e){setError(errorOf(e));throw e}
  });
 }
 async function saveHeader(field:"date"|"note"){
  const current=selected;if(!current||current.storedStatus!=="DRAFT")return;
  const editRevision=headerEditRevisions.current[field];
  const value=field==="date"?current.plannedSendDate:current.note;
  const saved=savedHeader.current.get(current.id);
  if(value===(field==="date"?saved?.date:saved?.note)){setHeaderDirty(prev=>({...prev,[field]:false}));headerDirtyRef.current={...headerDirtyRef.current,[field]:false};return}
  setHeaderSaving(n=>n+1);setHeaderSaveFailed(false);
  try{
   await write("/orders/"+current.id,"PATCH",field==="date"?{plannedSendDate:value}:{note:value});
   // The draft chip shows the planned date; follow the saved value at once (user 2026-11-03).
   if(field==="date")setDrafts(prev=>prev.map(d=>d.id===current.id?{...d,plannedSendDate:value}:d));
   if(headerEditRevisions.current[field]===editRevision){setHeaderDirty(prev=>({...prev,[field]:false}));headerDirtyRef.current={...headerDirtyRef.current,[field]:false}}
  }catch{setHeaderSaveFailed(true)/* Banner and modal explain the error; leave the typed value intact. */}
  finally{setHeaderSaving(n=>n-1)}
 }
 async function saveDraftNow(){
  const ok=(await Promise.all([...editors.current.values()].map(e=>e.flush()))).every(Boolean);
  if(headerDirtyRef.current.date)await saveHeader("date");
  if(headerDirtyRef.current.note)await saveHeader("note");
  if(ok&&!headerDirtyRef.current.date&&!headerDirtyRef.current.note)setNotice("草稿已儲存");
  else setError("部分欄位未能儲存，請確認錯誤後重試");
 }
 useEffect(()=>{
  if(!selected||selected.storedStatus!=="DRAFT"||!(headerDirtyRef.current.date||headerDirtyRef.current.note))return;
  const timer=setTimeout(()=>{if(headerDirtyRef.current.date)void saveHeader("date");if(headerDirtyRef.current.note)void saveHeader("note")},900);
  return()=>clearTimeout(timer);
 },[selected?.id,selected?.plannedSendDate,selected?.note]);
 async function lineCommit(row:GridLine,patch:Partial<GridLine>,final:boolean){
  if(!selected||selected.storedStatus!=="DRAFT")throw new Error("只有草稿可修改叫貨明細");
  const line={...patch,...(!row.id?{...row,...patch}:{}),...(!row.id?{sortOrder:Date.now()}:{} )};
  const data=await write("/orders/"+selected.id+"/lines","POST",{operation:"save",lineId:row.id||undefined,line,final});
  const saved=data.lines.find(l=>l.id===(data.savedLineId??row.id));if(!saved)throw new Error("未取得明細儲存確認，請保留輸入後重試");return saved;
 }
 function confirmRemoveLine(row:GridLine){return confirm({title:"刪除叫貨品項",description:"確定刪除「"+(row.itemName||row.vendorItemName)+"」？"})}
 async function removeLine(row:GridLine){if(!selected)return;
  try{await write("/orders/"+selected.id+"/lines","POST",{operation:"delete",lineId:row.id})}
  catch(error){setError("刪除失敗，請再試一次（"+errorOf(error)+"）");throw error}}
 async function sent(){if(!selected||!await prepareSwitch())return;const current=cached.current.get(selected.id)??selected;const okay=await confirm({title:"送出叫貨單",description:"來源："+current.sourceName+"；品項："+current.lines.length+" 列。確認送出後將記錄實際送出時間與版本 1。",confirmLabel:"確認送出"});if(okay)await write("/orders/"+current.id+"/send","POST",{})}
 async function voidOrder(){if(!selected||!await prepareSwitch())return;if(await confirm({title:"作廢叫貨單",description:"確定作廢？歷史紀錄會保留。",confirmTone:"danger",confirmLabel:"作廢"}))await write("/orders/"+selected.id+"/void","POST",{})}
 async function saveSource(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!sourceForm)return;setBusy(true);try{
   if(sourceForm.id){const original=sources.find(x=>x.id===sourceForm.id);
    await call("/sources/"+sourceForm.id,"PATCH",{name:sourceForm.name,conditions:sourceForm.conditions,paymentTerms:sourceForm.paymentTerms,note:sourceForm.note,sortOrder:sourceForm.sortOrder??original?.sortOrder??0});
   }
   else await call("/sources","POST",{name:sourceForm.name,kind:sourceForm.kind,conditions:sourceForm.conditions,paymentTerms:sourceForm.paymentTerms,note:sourceForm.note});
   setSourceForm(null);await refresh();void refreshLists().catch(e=>setError(errorOf(e)));
  }catch(err){setError(errorOf(err))}finally{setBusy(false)}}
 function editReceipt(target:OrderingReceipt,order:DisplayOrder){
  setReceipt({id:order.id,receiptId:target.id,no:target.erpPurchaseNo.replace(/^341A-/,""),date:target.receivedDate,note:target.note??""});
 }
 async function deleteReceipt(target:OrderingReceipt,order:DisplayOrder){
  if(!await confirm({title:"刪除到貨紀錄",description:"確定刪除「"+target.erpPurchaseNo+"」？刪除後這些品項的已到數量會扣回。",confirmLabel:"刪除到貨",confirmTone:"danger"}))return;
  try{await write("/orders/"+order.id+"/receipts/"+target.id,"DELETE",{})}catch{/* write reports error */}
 }
 async function receive(value:ReceiptSubmission){if(!receipt||!selected)return;
  // A second click would queue a second receipt against the refreshed version and double-count it.
  if(receiptSavingRef.current)return;receiptSavingRef.current=true;setReceiptSaving(true);
  try{await saveReceipt(receipt,selected,value)}finally{receiptSavingRef.current=false;setReceiptSaving(false)}
 }
 async function saveReceipt(receipt:ReceiptForm,selected:DisplayOrder,value:ReceiptSubmission){
  const lines=value.lines.map(l=>({lineId:l.lineId,quantity:l.quantity}));
  const fullNo="341A-"+value.no;
  if(selected.receipts.some(x=>x.id!==receipt.receiptId&&x.erpPurchaseNo===fullNo)&&
   !await confirm({title:"進貨單號重複",description:"本張叫貨單已有「"+fullNo+"」的到貨紀錄。可以繼續登記，但請先確認沒有重複計算。",confirmLabel:"繼續登記"}))return;
  try{const path="/orders/"+receipt.id+"/receipts"+(receipt.receiptId?"/"+receipt.receiptId:"");
   const result=await write(path,receipt.receiptId?"PUT":"POST",{erpPurchaseNo:value.no,receivedDate:value.date,note:value.note,lines});
   if(result)setReceipt(null);
  }catch{/* write() reports error, keep form for review. */}
 }
 async function closeRemaining(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!selected||!closing)return;
  const value=await write("/orders/"+selected.id+"/close","POST",{lineId:closing.id,closedAs:closing.kind,reason:closing.reason});if(value)setClosing(null)}
 function xlsxFile(order:DisplayOrder){
  const date=order.plannedSendDate??order.sentAt?.slice(0,10)??nowDate();
  const bytes=buildXlsx([orderSheet({sourceName:order.sourceName,sourceKind:order.sourceKind,date,note:order.note,lines:order.lines})]);
  return new File([new Uint8Array(bytes) as BlobPart],exportFileName(order.sourceName,date),{type:XLSX_MIME});
 }
 function hasPendingExportEdits(){
  return Object.values(editorStates).some(state=>state.dirty||state.saving||state.failed)
   ||headerDirtyRef.current.date||headerDirtyRef.current.note||headerSaving>0||Boolean(revisingRef.current);
 }
 async function saveForExcelShare(){
  // Unlike navigation, Excel export must never discard unsaved fields or revision edits.
  if(revisingRef.current){
   await saveRevision();
   if(revisingRef.current){setError("修改尚未儲存完成，請檢查欄位後再分享 Excel。");return false}
   return true;
  }
  const saved=(await Promise.all([...editors.current.values()].map(editor=>editor.flush()))).every(Boolean);
  if(headerDirtyRef.current.date)await saveHeader("date");
  if(headerDirtyRef.current.note)await saveHeader("note");
  if(!saved||headerDirtyRef.current.date||headerDirtyRef.current.note){
   setError("仍有未儲存或儲存失敗的內容，請先確認欄位後再分享 Excel。");
   return false;
  }
  return true;
 }
 async function exportOrder(order:DisplayOrder){
  if(compact){
   if(sharingExcel)return;
   // One button: save pending edits, then try the native iPhone share sheet.
   // The common clean path reaches navigator.share before the first await.
   const needsSave=hasPendingExportEdits();
   setSharingExcel(true);
   try{
    if(needsSave&&!await saveForExcelShare())return;
    const file=xlsxFile(cached.current.get(order.id)??order);
    // Safari may lose transient activation during an async save. Attempt native sharing
    // anyway and fall back to downloading the newly saved XLSX, never an old snapshot.
    const outcome=await shareExcelFile(file,downloadExcelFile);
    if(outcome==="downloaded")setNotice("瀏覽器無法開啟原生分享，已改為下載最新 Excel。");
   }catch(e){setError(errorOf(e))}
   finally{setSharingExcel(false)}
   return;
  }
  // Desktop retains the exact previous export workflow and filename.
  if(!await prepareSwitch())return;order=cached.current.get(order.id)??order;
  const fallback=order.plannedSendDate??order.sentAt?.slice(0,10)??nowDate();
  const bytes=buildXlsx([orderSheet({sourceName:order.sourceName,sourceKind:order.sourceKind,date:fallback,note:order.note,lines:order.lines})]);
  const blob=new Blob([new Uint8Array(bytes) as BlobPart],{type:XLSX_MIME});
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=exportFileName(order.sourceName,fallback);a.click();URL.revokeObjectURL(url);
 }
 function startRevision(){
  if(!selected||selected.storedStatus!=="SENT")return;
  setOrderView("lines");
  setRevising({orderId:selected.id,lines:selected.lines.map(l=>({...l})),note:selected.note,deleted:[],added:new Set()});
 }
 async function reviseCommit(row:GridLine,patch:Partial<GridLine>):Promise<GridLine>{
  const r=revisingRef.current;if(!r)throw new Error("目前不在修改模式");
  let saved:ReviseLine;
  if(row.id>0&&r.lines.some(l=>l.id===row.id)){
   saved=applyRevise(r.lines.find(l=>l.id===row.id)!,patch);
   setRevising({...r,lines:r.lines.map(l=>l.id===row.id?saved:l)});
  }else{
   const id=localLineId--;
   saved=applyRevise({...row,id,sortOrder:Date.now(),received:0,quantity:null,vendorNameFollows:true} as ReviseLine,{...row,...patch});
   setRevising({...r,lines:[...r.lines,saved],added:new Set([...r.added,id])});
  }
  return saved;
 }
 async function reviseDelete(row:GridLine){
  const r=revisingRef.current;if(!r)return;
  const line=r.lines.find(l=>l.id===row.id);if(!line)return;
  if(line.received>0){setError("「"+(line.itemName||line.vendorItemName)+"」已有到貨，不能刪除");return}
  const added=new Set(r.added),wasAdded=added.delete(line.id);
  setRevising({...r,lines:r.lines.filter(l=>l.id!==line.id),added,deleted:wasAdded?r.deleted:[...r.deleted,line.id]});
 }
 async function reorderLines(lineIds:number[]){
  if(!selected||selected.storedStatus!=="DRAFT")return;
  await write("/orders/"+selected.id+"/lines","POST",{operation:"reorder",lineIds});
 }
 async function reviseReorder(lineIds:number[]){
  const r=revisingRef.current;if(!r)return;
  const moved=lineIds.map((id,i)=>({...r.lines.find(l=>l.id===id)!,sortOrder:(i+1)*10}));
  setRevising({...r,lines:[...r.lines.filter(l=>!lineIds.includes(l.id)),...moved]});
 }
 async function cancelRevision(){
  await Promise.all([...editors.current.values()].map(e=>e.flush()));
  if(reviseChanged(revisingRef.current)&&!await confirm({title:"放棄修改",description:"確定放棄這次對已送出叫貨單的修改？",confirmLabel:"放棄修改",confirmTone:"danger"}))return;
  editors.current.forEach(e=>e.discard());setRevising(null);
 }
 async function saveRevision(){
  if(!(await Promise.all([...editors.current.values()].map(e=>e.flush()))).every(Boolean)){setError("有欄位尚未完成，請確認後再儲存");return}
  const r=revisingRef.current,order=r?cached.current.get(r.orderId):null;if(!r||!order)return;
  const lines=r.lines.flatMap((l):Record<string,unknown>[]=>{
   const payload=revisePayload(l);
   if(r.added.has(l.id))return [{...payload,sortOrder:l.sortOrder}];
   const o=order.lines.find(x=>x.id===l.id);
   return o&&JSON.stringify(payload)===JSON.stringify(revisePayload({...o,received:o.received}))?[]:[{...payload,lineId:l.id}];
  });
  if(!lines.length&&!r.deleted.length&&r.note===order.note){setRevising(null);return}
  setBusy(true);
  try{await write("/orders/"+r.orderId+"/revise","POST",{lines,deleted:r.deleted,...(r.note!==order.note?{note:r.note}:{})});setRevising(null);setNotice("修改已儲存，版本已更新")}
  catch{/* write() reports the error; stay in edit mode with the edits intact. */}
  finally{setBusy(false)}
 }
 async function deleteDraft(){
  if(!selected||selected.storedStatus!=="DRAFT")return;
  const current=cached.current.get(selected.id)??selected;
  if(!await confirm({title:"刪除草稿",description:"確定刪除這張草稿"+(current.lines.length?"（"+current.lines.length+" 列品項）":"")+"？刪除後無法復原。",confirmLabel:"刪除",confirmTone:"danger"}))return;
  editors.current.forEach(e=>e.discard());headerDirtyRef.current={date:false,note:false};setHeaderDirty({date:false,note:false});
  try{
   await enqueue("order:"+current.id,()=>call("/orders/"+current.id,"DELETE",{expectedVersion:cached.current.get(current.id)?.version??current.version}));
   cached.current.delete(current.id);setNotice("草稿已刪除");await openDraft(current.sourceId);
  }catch(e){setError(errorOf(e))}
 }
 // A draft row naming an item still waiting to arrive (same 品號, 品名, 廠商品號 or 廠商品名) is framed in
 // red so it is not ordered twice (user 2026-11-03).
 const pendingWarning=useMemo(()=>{
  const index=new Map<string,OrderingPendingLine[]>();
  const norm=(v:string|undefined)=>(v??"").trim().toLocaleLowerCase();
  for(const p of pending)for(const [field,value] of [["c",p.itemCode],["n",p.itemName],["vc",p.vendorItemCode],["vn",p.vendorItemName]] as const){
   const v=norm(value);if(v)(index.get(field+":"+v)??(index.set(field+":"+v,[]),index.get(field+":"+v)!)).push(p);
  }
  return (row:{itemCode:string;itemName:string;vendorItemCode:string;vendorItemName:string})=>{
   const hits=new Map<number,OrderingPendingLine>();
   for(const [field,value] of [["c",row.itemCode],["n",row.itemName],["vc",row.vendorItemCode],["vn",row.vendorItemName]] as const){
    const v=norm(value);if(v)for(const p of index.get(field+":"+v)??[])hits.set(p.lineId,p);
   }
   return hits.size?"未到貨已有：\n"+[...hits.values()].map(p=>p.sourceName+" "+displayDate(p.orderDate).slice(5)+" "+(p.itemName||p.vendorItemName||p.itemCode)+" 未到 "+p.remaining+(p.unit?" "+p.unit:"")).join("\n"):undefined;
  };
 },[pending]);
 // 修改 stays available after a partial receipt, until the order is 結案 (user 2026-11-09).
 const current=selected,editable=current?.storedStatus==="DRAFT",revisable=current?.status==="SENT"||current?.status==="PARTIAL",
  // After a partial receipt only 廠商品號／廠商品名 can change, so quantities are never edited after goods arrive (user 2026-11-09).
  vendorOnly=current?.status==="PARTIAL",revisingNow=!!revising&&revising.orderId===current?.id&&current?.storedStatus==="SENT";
 const currentSaveStates:OrderingGridState[]=[{dirty:headerDirty.date||headerDirty.note,saving:headerSaving>0,failed:headerSaveFailed},...Object.entries(editorStates).filter(([key])=>key.startsWith(current?.id+"-")).map(([,state])=>state)];
 const orderedVendors=useMemo(()=>{
  const priorities=new Map(vendorTabOrder.map((id,i)=>[id,i]));
  return vendors.slice().sort((a,b)=>{
   if(a.name==="其他")return 1;
   if(b.name==="其他")return -1;
   const rankA=priorities.get(a.id),rankB=priorities.get(b.id);
   if(rankA!==undefined&&rankB!==undefined)return rankA-rankB;
   if(rankA!==undefined)return -1;
   if(rankB!==undefined)return 1;
   return a.sortOrder-b.sortOrder||a.id-b.id;
  });
 },[vendors,vendorTabOrder]);
 const movableVendors=orderedVendors.filter(x=>x.name!=="其他");
 const vendorOther=orderedVendors.find(x=>x.name==="其他");
 const activeVendorId=vendorAll?current?.sourceId??vendorSelected:null;
 async function chooseVendor(id:number){if(id===current?.sourceId&&vendorAll)return;await openDraft(id);void refreshVendorStatus()}
 async function savePersonalVendorOrder(ids:number[]){
  const before=vendorTabOrder;setVendorTabOrder(ids);
  try{await call("/preferences/vendors","PUT",{sourceIds:ids})}
  catch(e){setVendorTabOrder(before);setError(errorOf(e))}
 }
 function moveVendor(id:number,targetId:number){
  if(id===targetId)return;
  const ids=movableVendors.map(x=>x.id),from=ids.indexOf(id),to=ids.indexOf(targetId);
  if(from<0||to<0)return;
  ids.splice(from,1);ids.splice(to,0,id);
  void savePersonalVendorOrder(ids);
 }
 async function updateVisibility(s:OrderingSource){
  if(s.isActive&&!await confirm({title:"隱藏叫貨來源",description:"隱藏「"+s.name+"」後不再提供建立新叫貨單；歷史紀錄和到貨資料會保留。",confirmLabel:"隱藏來源"}))return;
  if(!await prepareSwitch())return;
  setBusy(true);
  try{await call("/sources/"+s.id,"PATCH",{isActive:!s.isActive});await refresh();setNotice(s.isActive?"來源已隱藏，歷史單保留":"來源已恢復")}
  catch(e){setError(errorOf(e))}finally{setBusy(false)}
 }
 // 管理視窗與共用順序一致，拖拉的位置就是儲存的位置。
 const orderedSources=active.slice().sort((a,b)=>a.sortOrder-b.sortOrder||a.id-b.id);
 async function changeSharedOrder(from:number,to:number){
  const ordered=orderedSources.slice();
  const moved=ordered.splice(from,1)[0];ordered.splice(to,0,moved);
  setBusy(true);
  try{await call("/sources/reorder","POST",{sourceIds:ordered.map(x=>x.id)});await refresh();setNotice("共用來源順序已更新，個人廠商頁籤順序不變")}
  catch(e){setError(errorOf(e))}finally{setBusy(false)}
 }
 const visibleSources=active.filter(x=>x.kind!=="VENDOR");
 // History list (drafts live on the source tabs, not here): search as you type; status narrows the loaded rows.
 useEffect(()=>{
  listQuery.current=new URLSearchParams({history:"1",...(search?{q:search}:{}),...(sourceFilter?{sourceId:sourceFilter}:{}),...(from?{from}:{}),...(to?{to}:{})}).toString();
  const timer=setTimeout(()=>{void call<OrderingListRow[]>("/orders?"+listQuery.current).then(setList).catch(e=>setError(errorOf(e)))},300);
  return ()=>clearTimeout(timer);
 },[search,sourceFilter,from,to]);
 // 顯示未結案 keeps 已送出／部分到貨 only (user 2026-11-03), like 門市訂購.
 const base=useMemo(()=>openOnly?list.filter(x=>x.status==="SENT"||x.status==="PARTIAL"):list,[list,openOnly]);
 // Counts always describe every order matching the search/source/date filters, not only open ones.
 const counts=useMemo(()=>list.reduce<Record<string,number>>((n,x)=>({...n,[x.status]:(n[x.status]??0)+1}),{}),[list]);
 const shown=status?base.filter(x=>x.status===status):base;
 const historyFilterControls=<>
  <StatusFilter label="叫貨狀態" value={openOnly&&!status?"OPEN_ONLY":status} onChange={code=>{setStatus(code);if(code===""||code==="CLOSED"||code==="VOID")setOpenOnly(false)}} counts={counts}
   options={(["SENT","PARTIAL","CLOSED","VOID"] as const).map(code=>({code,label:ORDERING_STATUS_LABELS[code],tone:STATUS_TONE[code]}))}/>
  <div className="cy-ordering-list-filters">
   <OrderingSourcePicker sources={sources} value={Number(sourceFilter)||0} onChange={id=>setSourceFilter(id?String(id):"")} includeHidden allowAll label="篩選叫貨來源"/>
   <DateInput className="cy-op-input" aria-label="起日" max="9999-12-31" value={from} onChange={e=>setFrom(e)}/>
   <span aria-hidden="true">～</span>
   <DateInput className="cy-op-input" aria-label="迄日" max="9999-12-31" value={to} onChange={e=>setTo(e)}/>
  </div>
 </>;
 const sourceNeedle=mobileSourceSearch.trim().toLocaleLowerCase();
 const mobileGeneralSources=active.filter(v=>v.kind!=="VENDOR"&&v.name.toLocaleLowerCase().includes(sourceNeedle));
 const mobileVendors=orderedVendors.filter(v=>v.name.toLocaleLowerCase().includes(sourceNeedle));
 const mobileSection=pane.pane==="list"?mobileListMode:viewPending?"pending":current?.storedStatus==="DRAFT"||!current?"drafts":"history";
 const sentDate=(o:{sentAt:string|null;plannedSendDate:string|null;createdAt:string})=>displayDate(o.sentAt??o.plannedSendDate??o.createdAt);
 const openLines=current?current.lines.filter(l=>l.quantity!==null&&l.received<l.quantity&&!l.closedAs):[];
 const currentSource=current?sources.find(x=>x.id===current.sourceId):undefined;
 const openMobileNewLine=(orderId:number,section?:OrderingSection)=>{
  const prefix=orderId+"-"+(section??(selected?orderingSections(selected.sourceKind)[0].key:""));
  const entry=[...editors.current].find(([key])=>key.startsWith(prefix));
  entry?.[1].openNew?.();
 };
 const startReceipt=()=>{if(current)setReceipt({id:current.id,no:"",date:nowDate(),note:""})};
 // 自訂中國貨 照片 (user 2026-11-11): one per line, kept until the order is 結案 or 作廢.
 const markPhoto=(orderId:number,lineId:number,has:boolean)=>{
  const patch=(o:DisplayOrder)=>({...o,lines:o.lines.map(l=>l.id===lineId?{...l,photo:has}:l)});
  const known=cached.current.get(orderId);if(known)cached.current.set(orderId,patch(known));
  setSelected(prev=>prev?.id===orderId?patch(prev):prev);
 };
 const photoOf=current&&current.sourceKind==="CN_CUSTOM"&&current.storedStatus!=="VOID"?(lineId:number)=>{
  const line=current.lines.find(l=>l.id===lineId);if(!line)return null;
  const open=current.status!=="CLOSED";if(!line.photo&&!open)return null;
  return <OrderingLinePhoto key={current.id+"-"+lineId} orderId={current.id} lineId={lineId} name={line.itemName||line.vendorItemName||line.itemCode||"品項"}
   hasPhoto={!!line.photo} canEdit={open} onChanged={has=>markPhoto(current.id,lineId,has)} onError={setError}/>;
 }:undefined;
 // 採購 only shows the photos already there (user 2026-11-11): no upload from the purchase table.
 const photoViewOf=current&&current.sourceKind==="CN_CUSTOM"?(lineId:number)=>{
  const line=current.lines.find(l=>l.id===lineId);if(!line?.photo)return null;
  return <OrderingLinePhoto key={current.id+"-view-"+lineId} orderId={current.id} lineId={lineId} name={line.itemName||line.vendorItemName||line.itemCode||"品項"}
   hasPhoto canEdit={false} onChanged={has=>markPhoto(current.id,lineId,has)} onError={setError}/>;
 }:undefined;
 const cnAvailable=!!current&&canCnPurchase&&current.sourceKind==="CN_CUSTOM"&&current.storedStatus==="SENT"&&!revisingNow;
 const showCn=cnAvailable&&orderView_==="purchase";
 const applyCnOrder=(x:CnOrder)=>{const data=remember(x as DisplayOrder);setSelected(prev=>prev?.id===data.id?data:prev);void refreshLists().catch(e=>setError(errorOf(e)))};
 const receiptBrief=(x:DisplayOrder["receipts"][number],current:DisplayOrder)=>receiptItemBrief(x.lines.map(l=>{const item=current.lines.find(i=>i.id===l.lineId);return {itemName:item?.itemName||item?.vendorItemName||item?.itemCode||"品項",quantity:l.quantity,unit:item?.unit??""}}));
 const sourceOrder=useRowReorder({ids:orderedSources.map(x=>x.id),disabled:busy,onMove:(from,to)=>void changeSharedOrder(from,to)});
 const sourceActions=(s:(typeof sources)[number])=><RowActions>
        <IconButton variant="table" icon={Icons.edit} label={"修改 "+s.name} disabled={busy} onClick={()=>setSourceForm({id:s.id,kind:s.kind==="VENDOR"?"VENDOR":"GENERAL",name:s.name,conditions:s.conditions,paymentTerms:s.paymentTerms,note:s.note,sortOrder:s.sortOrder})}/>
       </RowActions>;
 const closeAction=(l:OrderingPendingLine)=><RowActions><RowTextButton text="指定結案" disabled={busy} onClick={()=>void reloadOrder(l.orderId).then(order=>{if(order)setClosing({id:l.lineId,kind:"SHORTAGE",reason:""})})}/></RowActions>;
 const receiptActions=(x:DisplayOrder["receipts"][number],current:DisplayOrder)=><RowActions>
          <IconButton icon={Icons.eye} label="顯示詳細" variant="table" onClick={()=>setReceiptDetail(x.id)}/>
          <IconButton icon={Icons.edit} label="修改到貨" variant="table" disabled={busy||current.storedStatus!=="SENT"} onClick={()=>editReceipt(x,current)}/>
          <IconButton icon={Icons.remove} label="刪除到貨" variant="table" tone="danger" disabled={busy||current.storedStatus!=="SENT"} onClick={()=>void deleteReceipt(x,current)}/>
         </RowActions>;
 const shownReceipt=current?.receipts.find(x=>x.id===receiptDetail);
 // 手機的 ⋯ 放在「返回」列最右邊，不另佔一行（使用者 2026-12-23）。
 const phoneMenu=compact&&current&&!viewPending&&(!vendorAll||current.sourceId===activeVendorId)?<OverflowMenu items={[
  {label:"分享 Excel",onClick:()=>void exportOrder(current),disabled:busy||sharingExcel},
  {label:"備註",onClick:()=>document.getElementById("cy-ordering-note")?.focus(),disabled:!editable},
  ...(editable?[{label:"儲存草稿",onClick:()=>void saveDraftNow(),disabled:busy},
   {label:"刪除草稿",onClick:()=>void deleteDraft(),disabled:busy,danger:true}]:[]),
  ...(current.storedStatus!=="DRAFT"?[{label:"回到草稿",onClick:()=>void openDraft(current.sourceId)}]:[]),
  ...(revisable?[{label:"修改",onClick:()=>startRevision()}]:[]),
  ...(current.storedStatus==="SENT"?[{label:"作廢",onClick:()=>void voidOrder(),danger:true}]:[]),
  ...(editRevisions(current.revisions).length?[{label:"修改紀錄",onClick:()=>setShowHistory(true)}]:[])
 ]}/>:null;
 const orderView=current?<>
      {!compact&&current.storedStatus!=="DRAFT"?<button type="button" className="cy-ordering-back-board" onClick={()=>void showPending()}>‹ 回到未到貨總清單</button>:null}
      <div className="cy-record-header">
       <div className="cy-ordering-title"><h2>{current.sourceName}</h2><StatusChip tone={STATUS_TONE[current.status]}>{ORDERING_STATUS_LABELS[current.status]}</StatusChip>
        {editable?<OrderingSaveStatus states={currentSaveStates}/>
         :current.sentAt?<span className="cy-ordering-title-meta">送出 {displayTime(current.sentAt)}・版本 {current.revision}{revisingNow?(vendorOnly?"・修改中（部分到貨，只能改廠商品號、廠商品名）":"・修改中"):""}</span>:null}</div>
       {compact?null:<div className="cy-record-actions">
        {revisingNow?<><button type="button" className="cy-op-button" onClick={()=>void cancelRevision()} disabled={busy}>取消</button>
         <button type="button" className="cy-op-button primary" onClick={()=>void saveRevision()} disabled={busy}>儲存</button></>:<>
        {current.storedStatus==="DRAFT"?<button type="button" className="cy-op-button" onClick={()=>void saveDraftNow()} disabled={busy}>儲存草稿</button>:null}
        {current.storedStatus!=="DRAFT"?<button type="button" className="cy-op-button" onClick={()=>void openDraft(current.sourceId)}>回到草稿</button>:null}
        <button type="button" className="cy-op-button" onClick={()=>void exportOrder(current)}>匯出 Excel</button>
        {current.storedStatus==="DRAFT"?<button type="button" className="cy-op-button danger" onClick={()=>void deleteDraft()}>刪除</button>
         :current.storedStatus==="SENT"?<button type="button" className="cy-op-button danger" onClick={()=>void voidOrder()}>作廢</button>:null}
        {revisable?<button type="button" className="cy-op-button" onClick={startRevision}>修改</button>:null}
        {current.storedStatus==="SENT"&&openLines.length&&!showCn?<button type="button" className="cy-op-button primary" onClick={startReceipt}>登記到貨</button>:null}
        {current.storedStatus==="DRAFT"?<button type="button" className="cy-op-button primary" onClick={()=>void sent()}>送出</button>:null}</>}
       </div>}
      </div>
      {compact&&(revisingNow||editable||(current.storedStatus==="SENT"&&openLines.length))?<ActionBar>
       {revisingNow?<><button type="button" className="cy-op-button" disabled={busy} onClick={()=>void cancelRevision()}>取消修改</button>
        <button type="button" className="cy-op-button primary" disabled={busy} onClick={()=>void saveRevision()}>儲存修改</button></>
       :editable?<><button type="button" className="cy-op-button" disabled={busy} onClick={()=>openMobileNewLine(current.id)}>＋新增品項</button>
        <button type="button" className="cy-op-button primary" disabled={busy} onClick={()=>void sent()}>送出叫貨</button></>
       :<button type="button" className="cy-op-button primary" disabled={busy} onClick={startReceipt}>登記到貨</button>}
      </ActionBar>:null}
      {current.storedStatus==="DRAFT"||currentSource?.kind==="VENDOR"?<div className="cy-ordering-meta">
       {current.storedStatus==="DRAFT"?<><span className="cy-ordering-meta-label">草稿</span>
        <div className="cy-ordering-meta-value" role="group" aria-label="草稿">
         {drafts.map(d=><button key={d.id} type="button" className={"cy-ordering-draft-chip"+(d.id===current.id?" active":"")} aria-pressed={d.id===current.id}
           onClick={()=>{if(d.id!==current.id)void reloadOrder(d.id)}}>{d.plannedSendDate?displayDate(d.plannedSendDate).slice(5):"無預計日"}</button>)}
         <button type="button" className="cy-ordering-draft-chip cy-ordering-draft-new" onClick={()=>void createDraft(current.sourceId)}>＋ 新草稿</button>
        </div></>:null}
       {currentSource?.kind==="VENDOR"?<><span className="cy-ordering-meta-label">廠商條件</span>
        <div className="cy-ordering-meta-value">
         {currentSource.conditions?<span className="cy-ordering-vendor-condition">{currentSource.conditions}</span>:<span className="cy-ordering-unset">未設定</span>}
         <span className="cy-ordering-meta-label cy-ordering-meta-inline">付款條件</span>
         {currentSource.paymentTerms?<span>{currentSource.paymentTerms}</span>:<span className="cy-ordering-unset">未設定</span>}
         {currentSource.note?<><span className="cy-ordering-meta-label cy-ordering-meta-inline">註記</span><span className="cy-ordering-source-note-text">{currentSource.note}</span></>:null}
         <button type="button" className="cy-op-button compact cy-ordering-meta-edit" onClick={()=>setSourceForm({id:currentSource.id,kind:"VENDOR",name:currentSource.name,conditions:currentSource.conditions,paymentTerms:currentSource.paymentTerms,note:currentSource.note,sortOrder:currentSource.sortOrder})}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>修改廠商</button>
        </div></>:null}
      </div>:null}
      {cnAvailable?<div className="cy-ordering-view-switch"><SegmentedControl label="叫貨單檢視" value={orderView_} onChange={v=>{if(v==="lines"&&cnDirty.current)void prepareSwitch().then(ok=>{if(ok)setOrderView("lines")});else setOrderView(v)}}
       options={[{value:"lines",label:"叫貨明細"},{value:"purchase",label:"採購"}]}/></div>:null}
      {showCn?<CnPurchasePanel order={current as CnOrder} onSaved={applyCnOrder} onError={setError} onNotice={setNotice} confirm={confirm} dirtyRef={cnDirty}
       canReceive={openLines.length>0} onReceive={startReceipt} photoOf={photoViewOf}/>:null}
      {current.receipts.length?<section className="cy-ordering-lines" aria-label="到貨紀錄"><h3>到貨紀錄<small>{current.receipts.length} 筆</small></h3>
       {/* Same bordered grid as 叫貨明細 below (user 2026-11-09); one receipt per line. */}
       {compact?<CompactTable label="到貨紀錄" columns={[{key:"date",label:"到貨日期",width:94,align:"center"},{key:"no",label:"進貨單號",width:110},{key:"items",label:"本次到貨品項"}]}
        rows={current.receipts.map(x=>({key:x.id,label:"到貨 "+x.erpPurchaseNo,cells:{date:displayDate(x.receivedDate),no:x.erpPurchaseNo,items:receiptBrief(x,current)},
         actions:<><span className="cy-ct-step">{x.createdBy||"—"} {displayTime(x.createdAt).slice(5)}</span>{x.note?<span className="cy-ct-step">有備註</span>:null}{receiptActions(x,current)}</>}))}/>:
       <div className="cy-ordering-grid-scroll"><table className="cy-ordering-grid cy-ordering-receipts" data-readonly>
        <colgroup><col className="cy-ordering-receipt-col-date"/><col className="cy-ordering-receipt-col-no"/><col/><col className="cy-ordering-receipt-col-by"/><col className="cy-ordering-receipt-col-note"/><col style={{width:rowActionsWidth(3)}}/></colgroup>
        <thead><tr><th>到貨日期</th><th>ERP 進貨單號</th><th>本次到貨品項</th><th>登記人／時間</th><th>備註</th><th className="is-center">操作</th></tr></thead><tbody>
        {current.receipts.map(x=><tr key={x.id}>
         <td data-label="到貨日期" className="cy-nowrap"><span className="cy-ordering-cell-text">{displayDate(x.receivedDate)}</span></td>
         <td data-label="ERP 進貨單號"><span className="cy-ordering-cell-text cy-mono">{x.erpPurchaseNo}</span></td>
         <td data-label="本次到貨品項"><span className="cy-ordering-cell-text cy-ordering-wrap">{receiptBrief(x,current)}</span></td>
         <td data-label="登記人／時間"><span className="cy-ordering-cell-text">{x.createdBy||"—"}<small className="cy-ordering-receipt-time">{displayTime(x.createdAt)}</small></span></td>
         <td data-label="備註"><span className="cy-ordering-cell-text cy-ordering-receipt-note" title={x.note||undefined}>{x.note||"—"}</span></td>
         <td data-label="操作">{receiptActions(x,current)}</td>
        </tr>)}</tbody></table></div>}</section>:null}
      {editable?<form onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();if(headerDirty.date)void saveHeader("date");if(headerDirty.note)void saveHeader("note")}}>
       <FormSection>
        <Field label="預計送出日期" size="s"><DateInput density="regular" className="cy-op-input" max="9999-12-31" disabled={!editable} value={current.plannedSendDate??""} onChange={e=>{headerEditRevisions.current.date++;headerDirtyRef.current={...headerDirtyRef.current,date:true};setHeaderDirty(v=>({...v,date:true}));setSelected(v=>v?{...v,plannedSendDate:e||null}:v)}} onBlur={()=>void saveHeader("date")}/></Field>
        <Field label="單據備註" size="m" hint={headerDirty.date||headerDirty.note?"離開欄位後自動儲存":undefined}><input id="cy-ordering-note" className="cy-op-input" disabled={!editable} value={current.note} onChange={e=>{headerEditRevisions.current.note++;headerDirtyRef.current={...headerDirtyRef.current,note:true};setHeaderDirty(v=>({...v,note:true}));setSelected(v=>v?{...v,note:e.target.value}:v)}} onBlur={()=>void saveHeader("note")}/></Field>
       </FormSection>
      </form>:null}
      {showCn?null:orderingSections(current.sourceKind).map(group=>{const gridKey=current.id+"-"+group.key+(revisingNow?"-revise":"");
       return <section key={group.key} className="cy-ordering-lines">
        <h3>{group.label}</h3>
        <OrderingGrid kind={current.sourceKind} section={group.key as OrderingSection} key={gridKey} lines={revisingNow?revising!.lines:current.lines} busy={busy} readOnly={!editable&&!revisingNow} {...gridBindings(gridKey)}
         warnRow={editable?pendingWarning:undefined} onCommit={revisingNow?reviseCommit:lineCommit} onDelete={revisingNow?reviseDelete:removeLine} confirmDelete={revisingNow?undefined:confirmRemoveLine} onReorder={revisingNow?reviseReorder:editable?reorderLines:undefined} vendorOnly={revisingNow&&vendorOnly}
         onCloseLine={current.storedStatus==="SENT"&&!revisingNow?row=>setClosing({id:row.id,kind:"SHORTAGE",reason:""}):undefined}
         photoCell={photoOf&&!revisingNow?row=>photoOf(row.id):undefined}/></section>})}
      {!editable&&(current.note||(revisingNow&&!vendorOnly))?<div className="cy-ordering-order-note">
        <span className="cy-ordering-order-note-label">單據備註</span>
        {revisingNow&&!vendorOnly?<input className="cy-op-input" aria-label="單據備註" maxLength={300} value={revising!.note} onChange={e=>setRevising({...revising!,note:e.target.value})}/>:<span className="cy-ordering-order-note-text">{current.note}</span>}
       </div>:null}
      {editRevisions(current.revisions).length?<section className="cy-ordering-lines"><h3>修改紀錄<small>{editRevisions(current.revisions).length} 筆</small>
        <button type="button" className="cy-op-button compact quiet" aria-expanded={showHistory} onClick={()=>setShowHistory(v=>!v)}>{showHistory?"收合":"展開"}</button></h3>
       {showHistory?<div className="cy-op-table-wrap"><table className="cy-op-table"><thead><tr><th>版本</th><th>時間</th><th>人員</th><th>內容</th></tr></thead><tbody>
        {editRevisions(current.revisions).map(x=><tr key={x.revision}><td>{x.revision}</td><td>{displayTime(x.at)}</td><td>{x.by}</td><td>{revisionSummary(x.summary)}</td></tr>)}</tbody></table></div>:null}</section>:null}
</>:null;
 return <section className="cy-ordering-page">
  <FeedbackBanner message={message} tone={messageTone}/>
  {messageTone==="danger"&&message?<button type="button" className="cy-op-button" onClick={()=>{setMessage(null);if(selected)void reloadOrder(selected.id);void refresh()}}>重新載入</button>:null}
  {compact?<ModuleSections label="手機叫貨功能"
   sections={[{key:"pending",label:"未到貨",badge:pending.length},{key:"drafts",label:"草稿"},{key:"history",label:"叫貨單"}] as const}
   value={mobileSection} onChange={key=>{if(key==="pending")void showPending();else void showMobileList(key)}}/>:null}
  <div className={"cy-md"+(showCn&&!compact?" is-cn-wide":"")} data-pane={pane.pane}>
   <section className="cy-op-panel cy-md-list" aria-label={compact?(mobileListMode==="drafts"?"草稿來源":"叫貨清單"):"叫貨紀錄"}>
    {compact&&mobileListMode==="drafts"?<div className="cy-mobile-choice-panel">
      <div className="cy-mobile-choice-heading">
       <h2>選擇叫貨來源</h2><p>選擇公司來源或廠商，開啟或建立草稿。</p>
      </div>
      <input type="search" className="cy-op-input" aria-label="搜尋叫貨來源或廠商" placeholder="搜尋來源或廠商" value={mobileSourceSearch}
       onChange={e=>setMobileSourceSearch(e.target.value)}/>
      {mobileGeneralSources.length?<section className="cy-mobile-choice-group" aria-label="公司內部來源">
       <h3>公司內部</h3><div className="cy-mobile-choice-list">
        {mobileGeneralSources.map(item=><ListRow key={item.id} title={item.name} trailing="開啟" disabled={busy} onClick={()=>void selectSource(item)}/>)}
       </div>
      </section>:null}
      {mobileVendors.length?<section className="cy-mobile-choice-group" aria-label="廠商來源">
       <h3>廠商</h3><div className="cy-mobile-choice-list">
        {mobileVendors.map(item=><ListRow key={item.id} title={item.name} trailing={<VendorDots status={vendorStatus.get(item.id)}/>} disabled={busy} onClick={()=>void chooseVendor(item.id)}/>)}
       </div>
      </section>:null}
      {!mobileGeneralSources.length&&!mobileVendors.length?<p className="cy-op-empty">{active.length?"找不到符合的來源或廠商。":"目前沒有可用的叫貨來源。"}</p>:null}
      <div className="cy-mobile-choice-actions">
       <button type="button" className="cy-op-button compact" onClick={()=>setManageSources(true)}>管理來源</button>
       {canRestock?<button type="button" className="cy-op-button compact" aria-expanded={restockOpen} onClick={()=>setRestockOpen(v=>!v)}>進貨輔助</button>:null}
      </div>
     </div>:<>
    {compact?<DataViewToolbar searchValue={search} onSearchChange={setSearch} searchLabel="搜尋叫貨清單"
      searchPlaceholder="搜尋品號、品名、進貨單號"
      beforeSearch={<OpenOnlyToggle value={openOnly} onChange={v=>{setOpenOnly(v);setStatus("")}}/>}
      filters={historyFilterControls}
      activeFilterCount={[!openOnly,status,sourceFilter,from,to].filter(Boolean).length}
      resultSummary={"共 "+shown.length+" 筆"}/>
    :<div className="cy-md-toolbar">
      <div className="cy-md-toolbar-lead">
       <OpenOnlyToggle value={openOnly} onChange={v=>{setOpenOnly(v);setStatus("")}}/>
       <input className="cy-op-input" type="search" aria-label="搜尋叫貨清單" placeholder="搜尋品號、品名、進貨單號" value={search} onChange={e=>setSearch(e.target.value)}/>
      </div>
      <div className="cy-ordering-history-advanced">{historyFilterControls}</div>
      <div className="cy-md-count">共 {shown.length} 筆</div>
    </div>}
    <div className="cy-op-list">
     {shown.map(o=>compact?<ListRow key={o.id} title={o.sourceName} subtitle={sentDate(o)+(o.sentAt?" 送出":" 建立")}
      trailing={<StatusChip tone={STATUS_TONE[o.status]}>{ORDERING_STATUS_LABELS[o.status]??o.status}</StatusChip>}
      selected={viewPending?focusOrder===o.id:current?.id===o.id} onClick={()=>void openFromList(o.id).catch(e=>setError(errorOf(e)))}/>
     :<button type="button" key={o.id} className={"cy-op-list-row cy-status-row cy-ordering-history-row "+((viewPending?focusOrder===o.id:current?.id===o.id)?"active":"")}
      aria-current={(viewPending?focusOrder===o.id:current?.id===o.id)?"true":undefined}
      onClick={()=>void openFromList(o.id).catch(e=>setError(errorOf(e)))}>
      <strong>{o.sourceName}</strong>
      <span>{sentDate(o)}{o.sentAt?" 送出":" 建立"}</span>
      <StatusChip tone={STATUS_TONE[o.status]}>{ORDERING_STATUS_LABELS[o.status]??o.status}</StatusChip>
     </button>)}
     {!shown.length?<div className="cy-op-empty">{compact?"沒有符合條件的叫貨單。":"沒有符合條件的叫貨紀錄。"}送出後的叫貨單才會出現在這裡。</div>:null}
    </div></>}
   </section>
   <section className="cy-op-panel cy-md-detail">
    {!compact||!viewPending?<MasterDetailBack label={compact?(current?.storedStatus==="DRAFT"?"返回草稿":"返回叫貨清單"):"返回草稿／紀錄"} onBack={()=>void backToMobileList()} disabled={busy} trailing={phoneMenu}/>:null}
    {!compact?<div className="cy-ordering-tabbar">
      <div className="cy-op-tabs" role="tablist" aria-label="叫貨來源">
       {/* 未到貨 is the first tab, set apart from the sources by a divider (user 2026-11-03). */}
       <button type="button" role="tab" className={viewPending?"active":""} aria-selected={viewPending} onClick={()=>void showPending()}>未到貨 {pending.length}</button>
       <span className="cy-ordering-tab-divider" aria-hidden="true"/>
       {visibleSources.map(s=><button key={s.id} type="button" role="tab"
         className={tab===s.id&&!vendorAll&&!viewPending?"active":""} aria-selected={tab===s.id&&!vendorAll&&!viewPending}
         onClick={()=>void selectSource(s)}>{s.name}</button>)}
       <button type="button" role="tab" className={vendorAll?"active":""} aria-selected={vendorAll} onClick={()=>void showVendors()}>廠商</button>
      </div>
      <button type="button" className="cy-op-button quiet cy-ordering-manage-source" onClick={()=>setManageSources(true)}>管理來源</button>
      {canRestock?<button type="button" className="cy-op-button primary cy-ordering-restock-trigger" aria-expanded={restockOpen} onClick={()=>setRestockOpen(v=>!v)}>進貨輔助</button>:null}
    </div>:null}
    {viewPending?<>
      <div className="cy-record-header"><div><h2>未到貨總清單</h2><p>{pendingLoading?"正在載入未到貨清單…":"依叫貨來源分組，最近送出的在上；共 "+pending.length+" 項未到。"}</p></div></div>
      {pending.length?<div className="cy-ordering-pending">
       {pendingBySource(pending).map(group=>{const open=!collapsedPending.has(group.sourceId);return <section key={group.sourceId} className="cy-ordering-pending-card cy-ordering-pending-source">
        <div className="cy-ordering-pending-head">
         <button type="button" className="cy-ordering-pending-toggle" aria-expanded={open}
          onClick={()=>setCollapsedPending(prev=>{const next=new Set(prev);if(next.has(group.sourceId))next.delete(group.sourceId);else next.add(group.sourceId);return next})}>
          <span className={"cy-ordering-pending-caret"+(open?" open":"")} aria-hidden="true">{Icons.chevronRight}</span>
          <strong>{group.sourceName}</strong><span>{group.orders.length} 張叫貨單・{group.lineCount} 項未到</span>
         </button>
         {/* One 登記到貨 per source (user 2026-11-30): one ERP 進貨單 may cover several of its orders. */}
         <button type="button" className="cy-op-button compact primary" disabled={busy} onClick={()=>setBatch(group)}>登記到貨</button>
        </div>
        {open?group.orders.map(order=>{const row=list.find(x=>x.id===order.orderId),status=row?.status??(order.lines.some(l=>l.received>0)?"PARTIAL":"SENT");
         return <div key={order.orderId} id={"cy-ordering-pending-"+order.orderId} className={"cy-ordering-pending-order"+(focusOrder===order.orderId?" is-focused":"")}>
          <div className="cy-ordering-pending-order-head"><strong>{compact?displayDate(order.sentAt.slice(0,10)).slice(5):displayDate(order.sentAt.slice(0,10))} 送出</strong><StatusChip tone={STATUS_TONE[status]}>{ORDERING_STATUS_LABELS[status]}</StatusChip>
           <span className="cy-ordering-pending-count">{order.lines.length} 項未到</span>
           <button type="button" className="cy-op-button compact soft" disabled={busy} onClick={()=>void reloadOrder(order.orderId)}>開啟叫貨單</button></div>
          {compact?<CompactTable label="未到貨品項" columns={[{key:"name",label:"品名"},{key:"qty",label:"叫貨",width:58,align:"right"},{key:"got",label:"已到",width:44,align:"right"},{key:"left",label:"剩餘",width:58,align:"right"}]}
           rows={order.lines.map(l=>({key:l.lineId,label:l.itemName||l.vendorItemName||"",cells:{name:l.itemName||l.vendorItemName,qty:l.quantity+(l.unit??""),got:l.received,left:<strong>{l.remaining}{l.unit}</strong>},
            actions:<><span className="cy-ct-note">{[l.itemCode,l.vendorItemCode&&"廠商 "+l.vendorItemCode].filter(Boolean).join("・")}</span>{closeAction(l)}</>,
            details:[{label:"廠商品名",wide:true,value:l.vendorItemName===l.itemName?null:l.vendorItemName}]}))}/>
    :<table className="cy-op-table cy-rt cy-rt-list cy-ordering-pending-table">
         <colgroup><col className="cy-ordering-pending-col-code"/><col/><col className="cy-ordering-pending-col-vcode"/><col/><col className="cy-ordering-pending-col-num"/><col className="cy-ordering-pending-col-num"/><col className="cy-ordering-pending-col-num"/><col style={{width:rowActionsWidth(0,1)}}/></colgroup>
         <thead><tr><th>品號</th><th>品名</th><th>廠商品號</th><th>廠商品名</th><th className="is-number">叫貨</th><th className="is-number">已到</th><th className="is-number">剩餘</th><th className="is-center">操作</th></tr></thead><tbody>
         {order.lines.map(l=>{const vendorName=l.vendorItemName||"",sameName=!vendorName||vendorName===l.itemName;return <tr key={l.lineId}>
          <td data-label="品號" data-priority="hide" className="cy-mono">{l.itemCode||<span className="cy-ordering-pending-empty">—</span>}</td>
          <td data-label="品名" data-priority="title">{l.itemName||vendorName}</td>
          <td data-rt="meta" className="cy-mono">{[l.itemCode,l.vendorItemCode&&"廠商 "+l.vendorItemCode].filter(Boolean).join("・")||"—"}</td>
          <td data-label="廠商品號" data-priority="hide" className="cy-mono">{l.vendorItemCode||<span className="cy-ordering-pending-empty">—</span>}</td>
          <td data-label="廠商品名" data-priority="hide" className={sameName?"cy-ordering-pending-same":undefined}>{vendorName||l.itemName}</td>
          <td data-label="叫貨" data-priority="hide" className="is-number">{l.quantity}<small>{l.unit}</small></td>
          <td data-label="已到" data-priority="hide" className={"is-number"+(l.received>0?" cy-ordering-pending-got":"")}>{l.received}</td>
          <td data-label="剩餘" data-rt="end" className="is-number cy-ordering-pending-left"><span className="cy-ordering-pending-left-label">剩 </span><strong>{l.remaining}</strong><small>{l.unit}</small></td>
          <td data-rt="action">{closeAction(l)}</td></tr>})}
        </tbody></table>}</div>}):null}
       </section>})}
      </div>:!pendingLoading?<p className="cy-op-empty">目前沒有未到貨的品項。</p>:null}
    </>
    :vendorAll?<>
      <div className="cy-ordering-vendor-picker">
       <div className="cy-ordering-vendor-bar">
        <label className="cy-ordering-vendor-search"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
         <input type="search" aria-label="速查廠商" placeholder="搜尋廠商" value={vendorQuery} onChange={e=>setVendorQuery(e.target.value)}/></label>
        <span className="cy-ordering-vendor-legend" aria-hidden="true">{VENDOR_DOTS.map(([key,tone,label])=><span key={key}><span className="cy-status-dot" data-tone={tone}/>{label==="已送出待到貨"?"待到貨":label==="有草稿"?"草稿":label}</span>)}</span>
        <button type="button" className="cy-op-button compact" onClick={()=>setSourceForm({kind:"VENDOR",name:"",conditions:"",paymentTerms:"",note:""})}>＋ 新增廠商</button>
       </div>
       <div className="cy-ordering-vendor-pills" role="tablist" aria-label="廠商（拖曳調整自己的順序）">
        {movableVendors.filter(v=>v.name.toLocaleLowerCase().includes(vendorQuery.trim().toLocaleLowerCase())).map(v=><button type="button" role="tab" key={v.id} className={activeVendorId===v.id?"active":""} aria-selected={activeVendorId===v.id}
         draggable={!busy} title="拖曳調整自己的廠商順序" onDragStart={e=>{vendorDragging.current=v.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(v.id))}}
         onDragOver={e=>{if(vendorDragging.current!==null)e.preventDefault()}} onDrop={e=>{e.preventDefault();if(vendorDragging.current!==null)moveVendor(vendorDragging.current,v.id);vendorDragging.current=null}}
         onDragEnd={()=>{vendorDragging.current=null}} onKeyDown={e=>{if(!e.altKey)return;const ix=movableVendors.findIndex(x=>x.id===v.id),target=movableVendors[ix+(e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0)];if(target&&target.id!==v.id){e.preventDefault();moveVendor(v.id,target.id)}}}
         onClick={()=>void chooseVendor(v.id)}>{v.name}<VendorDots status={vendorStatus.get(v.id)}/></button>)}
        {vendorOther?<><span className="cy-ordering-vendor-sep" aria-hidden="true"/>
         <button type="button" role="tab" className={activeVendorId===vendorOther.id?"active":""} aria-selected={activeVendorId===vendorOther.id} onClick={()=>void chooseVendor(vendorOther.id)}>其他<VendorDots status={vendorStatus.get(vendorOther.id)}/></button></>:null}
       </div>
      </div>
      {current&&current.sourceId===activeVendorId?orderView:busy?<Loading/>:!orderedVendors.length?<p className="cy-op-empty">目前沒有可使用的廠商來源。</p>:null}
    </>
    :current?orderView:busy?<Loading/>:<MasterDetailEmpty title="選擇叫貨來源"/>}
   </section>
  </div>
  {manageSources&&!hiddenSourcesOpen&&!sourceForm?<Dialog open title="管理叫貨來源" onClose={()=>setManageSources(false)} size="large">
    <div className="cy-ordering-source-management">
     <div className="cy-ordering-source-toolbar">
      <button type="button" className="cy-op-button" onClick={()=>setHiddenSourcesOpen(true)}>查看已隱藏來源（{sources.filter(x=>!x.isActive).length}）</button>
      <button type="button" className="cy-op-button primary" onClick={()=>setSourceForm({kind:"GENERAL",name:"",conditions:"",paymentTerms:"",note:""})}>＋ 新增來源</button>
     </div>
     {compact?<CompactTable label="叫貨來源" columns={[{key:"grip",label:"",width:32,align:"center"},{key:"no",label:"#",width:28,align:"center"},{key:"name",label:"名稱"},{key:"state",label:"狀態",width:86,align:"center"},{key:"act",label:"操作",width:38,align:"center"}]}
      rows={orderedSources.map((s,i)=>({key:s.id,label:s.name,attributes:sourceOrder.target(s.id),cells:{grip:sourceOrder.handle(s.id,s.name),no:i+1,name:s.name,state:<StatusToggle checked={s.isActive} label={"隱藏 "+s.name} disabled={busy} onChange={()=>void updateVisibility(s)}/>,act:sourceActions(s)},
       details:[{label:"類型",wide:true,value:s.kind==="VENDOR"?"外部廠商":"公司內部"},{label:"叫貨條件",wide:true,value:s.conditions},{label:"付款條件",wide:true,value:s.paymentTerms}]}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-ordering-source-table">
      <colgroup><col style={{width:40}}/><col style={{width:52}}/><col/><col style={{width:"7em"}}/><col style={{width:"23%"}}/><col style={{width:"20%"}}/><col style={{width:86}}/><col style={{width:rowActionsWidth(1)}}/></colgroup>
      <thead><tr><th scope="col" aria-label="拖拉排序"/><th scope="col" className="cy-ordering-source-center">項次</th><th scope="col">名稱</th><th scope="col">類型</th><th scope="col">叫貨條件</th><th scope="col">付款條件</th><th scope="col" className="cy-ordering-source-center">狀態</th><th scope="col" className="cy-ordering-source-center">操作</th></tr></thead>
      <tbody>{orderedSources.map((s,i)=><tr key={s.id} {...sourceOrder.rowProps(s.id)}>
       <td className="cy-ordering-source-grip">{sourceOrder.handle(s.id,s.name)}</td><td className="cy-ordering-source-center">{i+1}</td>
       <td data-label="名稱" data-priority="title"><strong>{s.name}</strong></td>
       <td data-label="類型">{s.kind==="VENDOR"?"外部廠商":"公司內部"}</td>
       <td data-label="叫貨條件">{s.conditions||"—"}</td>
       <td data-label="付款條件">{s.paymentTerms||"—"}</td>
       <td data-label="狀態" className="cy-ordering-source-center"><StatusToggle checked={s.isActive} label={"隱藏 "+s.name} disabled={busy} onChange={()=>void updateVisibility(s)}/></td>
       <td data-label="操作" data-priority="wide">{sourceActions(s)}</td></tr>)}</tbody>
     </table></div>}
    </div>
  </Dialog>:null}
  {hiddenSourcesOpen?<Dialog size="small" open title="已隱藏叫貨來源" onClose={()=>setHiddenSourcesOpen(false)}>
   <div className="cy-op-table-wrap">{compact?<CompactTable label="已隱藏叫貨來源" empty="目前沒有已隱藏的來源。" columns={[{key:"name",label:"名稱"},{key:"kind",label:"類型",width:70},{key:"state",label:"狀態",width:92,align:"center"}]}
      rows={sources.filter(x=>!x.isActive).map(s=>({key:s.id,label:s.name,cells:{name:s.name,kind:s.kind==="VENDOR"?"外部廠商":"公司內部",state:<StatusToggle checked={s.isActive} offText="已隱藏" label={"恢復 "+s.name} disabled={busy} onChange={()=>void updateVisibility(s)}/>}}))}/>
        :<table className="cy-op-table cy-rt cy-ordering-source-table">
    <colgroup><col/><col style={{width:"7em"}}/><col style={{width:86}}/></colgroup>
    <thead><tr><th scope="col">名稱</th><th scope="col">類型</th><th scope="col" className="cy-ordering-source-center">狀態</th></tr></thead>
    <tbody>{sources.filter(x=>!x.isActive).map(s=><tr key={s.id}>
     <td data-label="名稱" data-priority="title">{s.name}</td><td data-label="類型">{s.kind==="VENDOR"?"外部廠商":"公司內部"}</td>
     <td data-label="狀態" className="cy-ordering-source-center"><StatusToggle checked={s.isActive} offText="已隱藏" label={"恢復 "+s.name} disabled={busy} onChange={()=>void updateVisibility(s)}/></td></tr>)}</tbody>
    </table>}{!compact&&!sources.some(x=>!x.isActive)?<p className="cy-op-empty">目前沒有已隱藏的來源。</p>:null}</div>
  </Dialog>:null}
  {sourceForm?<Dialog size="medium" showCloseButton={false} open title={sourceForm.id?"修改叫貨來源":"新增叫貨來源"} onClose={()=>setSourceForm(null)} footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={()=>setSourceForm(null)}>取消</button><button type="submit" form="cy-ordering-source-form" className="cy-op-button primary" disabled={busy}>儲存</button></div>}><form id="cy-ordering-source-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void saveSource(e)}>
    <FormSection>
     <Field label="名稱" size="m" required><input className="cy-op-input" maxLength={40} required value={sourceForm.name} onChange={e=>setSourceForm(s=>s?{...s,name:e.target.value}:s)}/></Field>
     {!sourceForm.id?<Field label="類型" size="s"><select className="cy-op-input" value={sourceForm.kind} onChange={e=>setSourceForm(s=>s?{...s,kind:e.target.value as "GENERAL"|"VENDOR"}:s)}><option value="GENERAL">公司內部</option><option value="VENDOR">外部廠商</option></select></Field>:null}
     <Field label="叫貨條件" size="m"><input className="cy-op-input" maxLength={500} value={sourceForm.conditions} onChange={e=>setSourceForm(s=>s?{...s,conditions:e.target.value}:s)}/></Field>
     <Field label="付款條件" size="m"><input className="cy-op-input" maxLength={200} placeholder="例如：月結30天、貨到付款" value={sourceForm.paymentTerms} onChange={e=>setSourceForm(s=>s?{...s,paymentTerms:e.target.value}:s)}/></Field>
     <Field label={<span className="cy-ordering-source-note-label">註記<span className="cy-ordering-source-note-count">{[...sourceForm.note].length}/300</span></span>} reportAs="註記" size="l"><textarea aria-label="註記" className="cy-op-input" rows={4} maxLength={300} value={sourceForm.note} onChange={e=>setSourceForm(s=>s?{...s,note:e.target.value}:s)}/></Field>
    </FormSection>
   </form></Dialog>:null}
  {receipt&&selected?<OrderingReceiptDialog title={receipt.receiptId?"修改到貨":"登記到貨"} rows={receiptRows(selected,receipt.receiptId)} remainingLabel={receipt.receiptId?"可填上限":"剩餘數量"}
   submitLabel={receipt.receiptId?"儲存修改":"儲存到貨"} busy={receiptSaving} onClose={()=>setReceipt(null)} onSubmit={receive}
   initial={{no:receipt.no,date:receipt.date,note:receipt.note,selected:receipt.receiptId?selected.receipts.find(r=>r.id===receipt.receiptId)?.lines.filter(l=>l.quantity>0).map(l=>"L"+l.lineId):[]}}/>:null}
  {batch?<OrderingReceiptDialog title={"登記到貨 — "+batch.sourceName} rows={batchFormRows(batch.orders.map(o=>({orderId:o.orderId,version:o.version,sentAt:o.sentAt,lines:o.lines})))} submitLabel="儲存到貨" busy={batchBusy}
   initial={{no:"",date:nowDate(),note:""}} onClose={()=>!batchBusy&&setBatch(null)} onSubmit={value=>saveBatch(batch,value)}/>:null}
  {shownReceipt&&current?<Dialog open size="medium" title={"到貨品項（"+shownReceipt.erpPurchaseNo+"）"} onClose={()=>setReceiptDetail(null)}>
   <div className="cy-op-table-wrap"><table className="cy-op-table cy-receipt-detail-table">
    <colgroup><col className="cy-receipt-detail-seq"/><col className="cy-receipt-detail-code"/><col/><col className="cy-receipt-detail-qty"/></colgroup>
    <thead><tr><th scope="col">項次</th><th scope="col">品號</th><th scope="col">品名</th><th scope="col" className="num">數量</th></tr></thead>
    <tbody>{shownReceipt.lines.map((l,n)=>{const item=current.lines.find(i=>i.id===l.lineId);return <tr key={l.lineId}>
     <td>{n+1}</td><td className="cy-mono">{item?.itemCode||"—"}</td><td>{item?.itemName||item?.vendorItemName||"品項"}</td><td className="num">{l.quantity} {item?.unit??""}</td></tr>})}</tbody>
   </table></div>
   {shownReceipt.note?<p className="cy-receipt-detail-note">備註：{shownReceipt.note}</p>:null}
  </Dialog>:null}
  {closing?<Dialog size="small" showCloseButton={false} open title="指定結案剩餘量" onClose={()=>setClosing(null)} footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={()=>setClosing(null)}>取消</button><button type="submit" form="cy-ordering-close-form" className="cy-op-button primary">確認</button></div>}><form id="cy-ordering-close-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void closeRemaining(e)}>
    <FormSection><Field label="原因" size="m"><select className="cy-op-input" value={closing.kind} onChange={e=>setClosing(v=>v?{...v,kind:e.target.value as typeof v.kind}:v)}><option value="SHORTAGE">缺貨</option><option value="CANCELLED">取消</option><option value="OTHER">其他</option></select></Field>
   <Field label="備註" size="l" required={closing.kind==="OTHER"}><input className="cy-op-input" value={closing.reason} onChange={e=>setClosing(v=>v?{...v,reason:e.target.value}:v)}/></Field>
    </FormSection>
  </form></Dialog>:null}
  {confirmationDialog}
  {canRestock?<OrderingRestockDrawer open={restockOpen} onClose={()=>setRestockOpen(false)} canQueryItem={canQueryItem}/>:null}
 </section>;
}
