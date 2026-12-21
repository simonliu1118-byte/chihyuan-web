import {useEffect,useRef,useState,type FormEvent} from "react";
import {apiRequest} from "../../api/client";
import {Dialog} from "../../ui/overlays/Dialog";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {CheckField} from "../../ui/forms/Field";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {OrderingSourceChips} from "../../ui/OrderingSourceChips";
import {displayOrderItem,displayCustomerName,type StoreOrder} from "../../../shared/store";
import type {OrderingListRow,OrderingSource} from "../../../shared/ordering";

type LinkLine={lineId:number;linked:boolean;sourceName:string;orderingOrderId:number|null;sent:boolean};
const ORDERING="/api/business/ordering",STORE="/api/business/store";
/**
 * 門市訂購 → 加入叫貨單 (V0.34.3, user 2026-12-21): pick the 叫貨來源 and the lines to add. The server adds them to
 * that source's current draft (merging quantity and note into a same-item line); lines already added show
 * 「已加入 來源」 and cannot be added again.
 */
export function StoreOrderingLinkDialog({order,busy,onClose,onSubmit}:{order:StoreOrder;busy:boolean;onClose:()=>void;
 onSubmit:(sourceId:number,lineIds:number[])=>Promise<void>}){
 const [sources,setSources]=useState<OrderingSource[]>([]),[sourceId,setSourceId]=useState(0),[links,setLinks]=useState<LinkLine[]|null>(null);
 const [draftSourceIds,setDraftSourceIds]=useState<number[]>([]),[vendorOrder,setVendorOrder]=useState<number[]>([]);
 const [selected,setSelected]=useState<Set<number>>(new Set()),[error,setError]=useState("");
 const all=useRef<HTMLInputElement>(null),[removing,setRemoving]=useState(false),{confirm,confirmationDialog}=useConfirmation({dismissible:false});
 useEffect(()=>{let valid=true;void Promise.all([
  apiRequest<OrderingSource[]>(ORDERING+"/sources"),
  apiRequest<{lines:LinkLine[]}>(STORE+"/orders/"+order.id+"/ordering-links"),
  apiRequest<OrderingListRow[]>(ORDERING+"/orders?status=DRAFT").catch(()=>[]),
  apiRequest<number[]>(ORDERING+"/preferences/vendors").catch(()=>[]),
 ]).then(([s,state,drafts,vendors])=>{if(!valid)return;
  setSources(s.filter(x=>x.isActive));setLinks(state.lines);setSelected(new Set(state.lines.filter(l=>!l.linked).map(l=>l.lineId)));
  setDraftSourceIds([...new Set(drafts.map(d=>d.sourceId))]);setVendorOrder(vendors);
 }).catch(e=>{if(valid)setError(e instanceof Error?e.message:"無法讀取叫貨資料")});return()=>{valid=false}},[order.id]);
 // Preselect the source the first not-yet-added item with a 品號 was last added to (ordering_item_last_source).
 useEffect(()=>{if(!links||!sources.length||sourceId)return;let valid=true;
  const first=order.lines.find(l=>l.itemCode&&links.some(k=>k.lineId===l.id&&!k.linked));if(!first)return;
  void apiRequest<{source_id:number}|null>(ORDERING+"/last-source?itemCode="+encodeURIComponent(first.itemCode)).then(r=>{if(valid&&r&&sources.some(s=>s.id===r.source_id))setSourceId(r.source_id)}).catch(()=>{});
  return()=>{valid=false}},[links,sources]);
 async function remove(lineId:number,sourceName:string){
  setError("");
  if(!await confirm({title:"移除叫貨單品項",description:"從 "+sourceName+" 草稿移除這個品項，並扣掉當初加入的數量與備註。",confirmLabel:"移除",cancelLabel:"返回"}))return;
  setRemoving(true);
  try{
   await apiRequest(STORE+"/orders/"+order.id+"/ordering/"+lineId,{method:"DELETE",json:{requestKey:crypto.randomUUID(),expectedVersion:order.version}});
   const state=await apiRequest<{lines:LinkLine[]}>(STORE+"/orders/"+order.id+"/ordering-links");
   setLinks(state.lines);setSelected(old=>new Set([...old,lineId]));
  }catch(err){setError(err instanceof Error?err.message:"移除失敗")}finally{setRemoving(false)}
 }
 const open=order.lines.filter(l=>l.id!==undefined&&links?.some(k=>k.lineId===l.id&&!k.linked));
 const count=open.filter(l=>selected.has(l.id!)).length;
 useEffect(()=>{if(all.current)all.current.indeterminate=count>0&&count<open.length},[count,open.length]);
 const toggle=(id:number,on:boolean)=>setSelected(old=>{const next=new Set(old);if(on)next.add(id);else next.delete(id);return next});
 async function submit(e:FormEvent){e.preventDefault();setError("");
  if(!sourceId){setError("請選擇叫貨來源");return}
  if(!count){setError("請勾選要加入的品項");return}
  try{await onSubmit(sourceId,open.filter(l=>selected.has(l.id!)).map(l=>l.id!))}catch(err){setError(err instanceof Error?err.message:"加入失敗")}
 }
 return <><Dialog open size="medium" showCloseButton={false} dismissible={false} title={"加入叫貨單："+displayCustomerName(order.customerName,order.honorific)} onClose={onClose}
  footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button><button type="submit" form="cy-store-ordering-link-form" className="cy-op-button primary" disabled={busy||!links||!open.length}>加入</button></div>}>
  <form id="cy-store-ordering-link-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void submit(e)}>
   {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
   <div className="cy-f cy-f-l" role="group" aria-label="叫貨來源"><span className="cy-f-label">叫貨來源<span className="cy-field-required" aria-hidden="true">＊</span></span>
    <OrderingSourceChips sources={sources} value={sourceId} onChange={setSourceId} draftSourceIds={draftSourceIds} vendorOrder={vendorOrder}/></div>
   <div className="cy-op-table-wrap" role="region" aria-label="訂購品項" tabIndex={0}><table className="cy-op-table cy-rt cy-ordering-grid cy-store-ordering-link-table">
    <colgroup><col className="cy-store-link-col-select"/><col className="cy-store-link-col-code"/><col/><col className="cy-store-link-col-quantity"/><col className="cy-store-link-col-state"/><col className="cy-store-link-col-action"/></colgroup>
    <thead><tr>
     <th scope="col" className="is-center" aria-label="選取"><CheckField ref={all} label={<span className="cy-ordering-visually-hidden">全選</span>} data-enter-skip="true" disabled={!open.length} checked={open.length>0&&count===open.length} onChange={e=>setSelected(e.target.checked?new Set(open.map(l=>l.id!)):new Set())}/></th>
     <th scope="col">品號</th><th scope="col">品名</th><th scope="col">數量</th><th scope="col">狀態</th><th scope="col" className="is-center">操作</th>
    </tr></thead>
    <tbody>{order.lines.map((l,i)=>{const link=links?.find(k=>k.lineId===l.id),done=!!link?.linked;
     return <tr key={l.id??i}>
      <td data-label="選取" className="is-center"><CheckField label={<span className="cy-ordering-visually-hidden">選取 {l.itemName}</span>} data-enter-skip="true" disabled={done||!links||l.id===undefined} checked={!done&&selected.has(l.id!)} onChange={e=>toggle(l.id!,e.target.checked)}/></td>
      <td data-label="品號" className="cy-mono">{l.itemCode}</td>
      <td data-label="品名" data-priority="title">{displayOrderItem(l)}</td>
      <td data-label="數量" className="cy-num">{l.quantity}</td>
      <td data-label="狀態">{done?"已加入 "+link!.sourceName+(link!.sent?"（已送出）":""):""}</td>
      <td data-label="操作" className="is-center">{done&&!link!.sent?<IconButton variant="table" icon={Icons.remove} tone="danger" label={"移除 "+l.itemName} tooltip="移除" disabled={busy||removing} onClick={()=>void remove(l.id!,link!.sourceName)}/>:null}</td>
     </tr>})}</tbody></table></div>
  </form>
 </Dialog>{confirmationDialog}</>;
}
