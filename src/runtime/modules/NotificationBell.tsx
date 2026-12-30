import {useCallback,useEffect,useId,useRef,useState} from "react";
import {Icons} from "../../ui/actions/icons";
import type {HubReminder,HubReminderPage} from "../../../shared/home-hub";
import {getHubReminders,HUB_UPDATED_EVENT,markPriceDeskSeen} from "../api/home-hub-client";
import type {HubNavigate} from "./HomePage";
import {priceDeskItemUrl,type PriceDeskLink} from "./item/price-desk-link";
import {LegalProposalsDialog} from "./HrLegalProposals";
import {ErpMissingDialog} from "./ErpMissingDialog";
import {requestFinanceReceipts} from "./finance/finance-events";
import {requestSalesOrders,type SalesOrderTarget} from "./sales/sales-order-events";
import {requestModuleSettings} from "./settings-events";
import "./home-hub.css";

const category=(item:HubReminder)=>item.kind==="bot"?(item.id==="blocked"?"BOT 受阻":"BOT 審稿"):item.kind==="finance"?"財務":item.kind==="salesOrder"?"銷售工單":item.kind==="erpMissing"?"ERP 同步":item.kind==="nameTag"?"商品":item.kind==="bankAccount"||item.kind==="legalWatch"||item.kind==="legalProposal"?"人事":item.kind==="priceDesk"?"價格觀測室":item.kind==="todo"?"個人待辦":item.kind==="personal"?"個人通知":"公司公告";
export function NotificationBell({onNavigate,priceDesk=null,isSuperAdmin=false}:{onNavigate:HubNavigate;priceDesk?:PriceDeskLink|null;isSuperAdmin?:boolean}){
 const [proposals,setProposals]=useState(false),[missing,setMissing]=useState(false),[open,setOpen]=useState(false),[page,setPage]=useState<HubReminderPage|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const root=useRef<HTMLDivElement>(null),openRef=useRef(false),serial=useRef(0),menuId=useId();
 openRef.current=open;
 const refresh=useCallback(async()=>{
  const n=++serial.current;
  try{const response=await getHubReminders(undefined,5);if(n===serial.current){setPage(response);setError("")}}
  catch(e){if(n===serial.current)setError(e instanceof Error?e.message:"通知提醒暫時無法讀取")}
 },[]);
 useEffect(()=>{
  void refresh();
  const timer=window.setInterval(()=>{if(document.visibilityState==="visible"&&!openRef.current)void refresh()},60_000);
  const focused=()=>{if(!openRef.current)void refresh()};
  const updated=()=>{void refresh()};
  window.addEventListener("focus",focused);window.addEventListener(HUB_UPDATED_EVENT,updated);
  return()=>{serial.current++;window.clearInterval(timer);window.removeEventListener("focus",focused);window.removeEventListener(HUB_UPDATED_EVENT,updated)};
 },[refresh]);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false)};
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)};
 },[open]);
 async function more(){
  if(!page?.nextCursor||busy)return;
  setBusy(true);
  try{
   const next=await getHubReminders(page.nextCursor,10);
   setPage(prev=>prev?{...next,items:[...prev.items,...next.items.filter(v=>!prev.items.some(x=>x.kind===v.kind&&x.id===v.id))]}:next);
  }catch(e){setError(e instanceof Error?e.message:"無法載入更多提醒")}finally{setBusy(false)}
 }
 function go(item:HubReminder){
  setOpen(false);
  if(item.kind==="bot")onNavigate("bot-center");
  // 品名標籤待確認 opens 商品設定 straight on the 品名標籤 tab (user 2026-12-13).
  else if(item.kind==="nameTag"){requestModuleSettings("items","item_name_tag");onNavigate("items")}
  else if(item.kind==="bankAccount")onNavigate("hr");
  // 人事法規有修正：開人事設定的人事法規頁。
  else if(item.kind==="finance"){requestFinanceReceipts();onNavigate("finance")}
  else if(item.kind==="salesOrder"){requestSalesOrders(item.id as SalesOrderTarget);onNavigate("orders")}
  else if(item.kind==="erpMissing")setMissing(true);
  else if(item.kind==="legalWatch"){requestModuleSettings("hr","legal-watch");onNavigate("hr")}
  // 法規更新待確認：超級管理員開人事法規頁的「更新提案」；其他有權限的人（沒有人事頁）開獨立的「法規更新確認」視窗。
  else if(item.kind==="legalProposal"){if(isSuperAdmin){requestModuleSettings("hr","legal-watch");onNavigate("hr")}else setProposals(true)}
  else if(item.kind==="priceDesk"){
   // 價格觀測室通知 (user 2026-12-13): open 價格觀測室 on that item (or its list for the folded line), then mark it seen.
   const nos=item.itemNos??[];
   if(priceDesk&&nos.length)window.open(nos.length===1?priceDeskItemUrl(priceDesk.origin,nos[0]):priceDesk.origin+"/","_blank","noopener,noreferrer");
   else onNavigate("items");
   if(nos.length)void markPriceDeskSeen(nos).then(()=>refresh()).catch(()=>{});
  }
  else if(item.kind==="todo")onNavigate("my-todos",{id:item.id});
  else onNavigate("announcements",{tab:item.kind,id:item.id});
 }
 // Without 價格觀測室 access the lines would only lead to a refusal, so they are not shown or counted.
 const hidePrice=priceDesk?.state==="denied";
 const total=Math.max(0,(page?.counts.total??0)-(hidePrice?page?.counts.priceDesk??0:0));
 const items=page?.items.filter(item=>!(hidePrice&&item.kind==="priceDesk"))??[];
 return <div className="cy-hub-bell" ref={root}>
  <button type="button" className="cy-hub-bell-trigger" aria-haspopup="dialog" aria-controls={menuId} aria-expanded={open}
   aria-label={"通知提醒"+(total?"，"+total+" 件待處理":"")} title="通知提醒" onClick={()=>{setOpen(old=>!old);if(!open)void refresh()}}>
   {Icons.bell}{total>0?<span className="cy-hub-bell-count" aria-hidden="true">{total>9?"9+":total}</span>:null}
  </button>
  {open?<div id={menuId} className="cy-hub-bell-popover" role="dialog" aria-label="通知提醒">
   <div className="cy-hub-bell-heading"><strong>通知提醒</strong><span>{total} 件待處理</span></div>
   <div className="cy-hub-bell-scroll">{items.length?items.map(item=><button type="button" key={item.kind+item.id} className="cy-hub-bell-item" onClick={()=>go(item)}>
    <strong>{item.title}</strong><span>{category(item)} · {item.subtitle}</span>
   </button>):<p className="cy-hub-empty">{page?"沒有待處理提醒":"正在讀取…"}</p>}</div>
   {error?<p className="cy-hub-error" role="alert">{error}</p>:null}
   {page?.more?<button type="button" className="cy-op-button compact cy-hub-bell-more" disabled={busy} onClick={()=>void more()}>載入更多（每次 10 件）</button>:null}
  </div>:null}
 {proposals?<LegalProposalsDialog onClose={()=>{setProposals(false);void refresh()}}/>:null}
 {missing?<ErpMissingDialog onClose={()=>{setMissing(false);void refresh()}}/>:null}
 </div>;
}
