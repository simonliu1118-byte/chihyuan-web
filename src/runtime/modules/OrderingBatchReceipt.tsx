import {Fragment,useMemo,useState,type FormEvent} from "react";
import type {OrderingPendingLine} from "../../../shared/ordering";
import {allocateOldestFirst,mergeBatchRows,num,shortDate,type MergedRow} from "../../../shared/ordering-batch";
import {Dialog} from "../../ui/overlays/Dialog";
import {Field,CheckField} from "../../ui/forms/Field";
import "../../ui/forms/entry-table.css";
import {DateInput} from "../../ui/forms/DateInput";
import {ExpandToggle} from "../../ui/data/ExpandToggle";
import {EXPAND_COLUMN_WIDTH} from "../../ui/actions/RowActions";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";

export type {BatchReceiptOrder} from "../../../shared/ordering-batch";
import type {BatchReceiptOrder} from "../../../shared/ordering-batch";
export interface BatchReceiptPayload {erpPurchaseNo:string;receivedDate:string;orders:{orderId:number;expectedVersion:number;lines:{lineId:number;quantity:number}[]}[]}
/** 登記到貨 for one source across its open orders: one ERP 進貨單, all saved or none (POST /receipts/batch). */
export function OrderingBatchReceipt({sourceName,orders,today,busy,onClose,onSubmit}:{
 sourceName:string;orders:readonly BatchReceiptOrder[];today:string;busy:boolean;onClose:()=>void;onSubmit:(payload:BatchReceiptPayload)=>Promise<void>;
}){
 const rows=useMemo(()=>mergeBatchRows(orders),[orders]);
 const [no,setNo]=useState(""),[date,setDate]=useState(today),[error,setError]=useState("");
 const [selected,setSelected]=useState<Set<string>>(()=>new Set(rows.map(r=>r.key)));
 const [alloc,setAlloc]=useState<Record<number,string>>(()=>Object.fromEntries(rows.flatMap(r=>r.lines.map(l=>[l.lineId,String(l.remaining)]))));
 const [open,setOpen]=useState<Set<string>>(new Set());
 const total=(row:MergedRow)=>row.lines.reduce((sum,l)=>sum+num(alloc[l.lineId]),0);
 function setTotal(row:MergedRow,value:string){
  const split=allocateOldestFirst(num(value),row.lines);
  setAlloc(old=>({...old,...Object.fromEntries(row.lines.map(l=>[l.lineId,String(split[l.lineId]??0)]))}));
 }
 async function submit(event:FormEvent){
  event.preventDefault();setError("");
  if(!/^\d{11}$/.test(no)){setError("ERP 進貨單號須為 11 碼數字");return}
  const chosen=rows.filter(r=>selected.has(r.key));
  if(!chosen.length||!chosen.some(r=>total(r)>0)){setError("請至少選一項並填本次到貨數量");return}
  if(chosen.some(r=>r.lines.some(l=>num(alloc[l.lineId])>l.remaining))){setError("本次到貨不可超過各叫貨單的剩餘數量");return}
  const byOrder=new Map<number,{lineId:number;quantity:number}[]>();
  for(const row of chosen)for(const l of row.lines){const q=num(alloc[l.lineId]);if(q>0)byOrder.set(l.orderId,[...(byOrder.get(l.orderId)??[]),{lineId:l.lineId,quantity:q}])}
  await onSubmit({erpPurchaseNo:no,receivedDate:date,orders:orders.filter(o=>byOrder.has(o.orderId)).map(o=>({orderId:o.orderId,expectedVersion:o.version,lines:byOrder.get(o.orderId)!}))});
 }
 return <Dialog open size="large" showCloseButton={false} dismissible={!busy} title={"登記到貨 — "+sourceName} className="cy-ordering-batch-receipt" onClose={onClose}
  footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button><button type="submit" form="cy-ordering-batch-receipt-form" className="cy-op-button primary" disabled={busy} aria-busy={busy||undefined}>登記到貨</button></div>}>
  <form id="cy-ordering-batch-receipt-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void submit(e)}>
   <div className="cy-ordering-batch-head">
    <Field label="ERP 進貨單號 341A-" size="m" required><input className="cy-op-input" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} value={no} onChange={e=>setNo(e.target.value.trim())}/></Field>
    <Field label="到貨日期" size="s" required><DateInput density="regular" className="cy-op-input" max="9999-12-31" value={date} onChange={setDate}/></Field>
   </div>
   {orders.length>1?<p className="cy-ordering-batch-hint">同一品項在多張叫貨單時合併成一列，只填總數；系統先補最早送出的叫貨單。按展開箭頭可逐張調整。</p>:null}
   {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
   <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-ordering-batch-table" aria-label="跨單到貨明細">
    <colgroup><col style={{width:EXPAND_COLUMN_WIDTH}}/><col className="cy-ordering-batch-col-select"/><col className="cy-ordering-batch-col-code"/><col/><col className="cy-ordering-batch-col-num"/><col className="cy-ordering-batch-col-input"/><col className="cy-ordering-batch-col-split"/></colgroup>
    <thead><tr><th scope="col" aria-label="展開分配"/><th scope="col" className="is-center">選取</th><th scope="col">品號</th><th scope="col">品名</th><th scope="col" className="is-number">未到合計</th><th scope="col" className="is-number">本次到貨</th><th scope="col">分配到叫貨單</th></tr></thead>
    <tbody>{rows.map((row,i)=>{const on=selected.has(row.key),many=row.lines.length>1,expanded=open.has(row.key),sum=total(row);
     return <Fragment key={row.key}><tr>
      <td className="is-center">{many?<ExpandToggle expanded={expanded} label={row.itemName+" 分配"} onToggle={()=>setOpen(old=>{const next=new Set(old);if(next.has(row.key))next.delete(row.key);else next.add(row.key);return next})}/>:null}</td>
      <td className="is-center" data-label="選取"><CheckField label={<span className="cy-ordering-visually-hidden">選取第 {i+1} 項 {row.itemName}</span>} checked={on} onChange={e=>setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(row.key);else next.delete(row.key);return next})}/></td>
      <td className="cy-mono" data-label="品號">{row.itemCode||"—"}</td><td data-priority="title">{row.itemName}</td>
      <td className="is-number" data-label="未到合計">{row.remaining}<small>{row.unit}</small></td>
      <td data-label="本次到貨"><Field label={"本次到貨 第"+(i+1)+"列"} presentation="cell"><input className="cy-op-input is-number" type="number" min="0" max={row.remaining} step="any" disabled={!on} value={String(sum)} onChange={e=>setTotal(row,e.target.value)}/></Field></td>
      <td className="cy-ordering-batch-split" data-label="分配到叫貨單" data-priority="wide">{many?row.lines.map(l=>shortDate(l.sentAt)+" 單 "+num(alloc[l.lineId])).join("、"):shortDate(row.lines[0].sentAt)+" 單"}</td>
     </tr>
     {many&&expanded?row.lines.map(l=><tr key={l.lineId} className="cy-ordering-batch-sub">
      <td/><td/><td/><td data-label="叫貨單">└ {shortDate(l.sentAt)} 單：未到 {l.remaining}</td><td/>
      <td data-label="本次到貨"><Field label={row.itemName+" "+shortDate(l.sentAt)+" 單本次到貨"} presentation="cell"><input className="cy-op-input is-number" type="number" min="0" max={l.remaining} step="any" disabled={!on} value={alloc[l.lineId]??"0"} onChange={e=>setAlloc(old=>({...old,[l.lineId]:e.target.value}))}/></Field></td><td/>
     </tr>):null}</Fragment>})}</tbody>
   </table></div>
  </form>
 </Dialog>;
}
