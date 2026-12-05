import {Fragment,useEffect,useRef,useState,type FormEvent} from "react";
import {Dialog} from "../../ui/overlays/Dialog";
import {Field,CheckField} from "../../ui/forms/Field";
import {DateInput} from "../../ui/forms/DateInput";
import {EntryTable,EntryHeading} from "../../ui/forms/EntryTable";
import {ExpandToggle} from "../../ui/data/ExpandToggle";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {buildReceiptLines,fillRow,rowOrdered,rowReceived,rowRemaining,rowTotalText,splitRowTotal,type ReceiptFormLineOut,type ReceiptFormRow,type ReceiptQuantities} from "../../../shared/ordering-receipt-form";

export interface ReceiptSubmission {no:string;date:string;note:string;lines:ReceiptFormLineOut[]}
export const RECEIPT_NOTE_MAX=200;
/**
 * The one 登記到貨 / 修改到貨 dialog (user 2026-12-05): used for a single order, for the cross-order batch
 * from 未到貨總清單, and to edit an existing receipt. The header is its own entry table right above the items.
 */
export function OrderingReceiptDialog({title,rows,remainingLabel="剩餘數量",submitLabel,initial,busy=false,onClose,onSubmit}:{
 title:string;rows:readonly ReceiptFormRow[];remainingLabel?:string;submitLabel:string;
 /** Header values, plus (edit mode) the rows the receipt already holds, ticked with their quantities. */
 initial:{no:string;date:string;note:string;selected?:readonly string[]};busy?:boolean;onClose:()=>void;onSubmit:(value:ReceiptSubmission)=>Promise<void>|void;
}){
 const [no,setNo]=useState(initial.no),[date,setDate]=useState(initial.date),[note,setNote]=useState(initial.note),[error,setError]=useState("");
 const [selected,setSelected]=useState<Set<string>>(()=>new Set(initial.selected??[]));
 const [qty,setQty]=useState<ReceiptQuantities>(()=>Object.assign({},...rows.filter(r=>initial.selected?.includes(r.key)).map(r=>fillRow(r,true))));
 const [open,setOpen]=useState<Set<string>>(new Set());
 const all=useRef<HTMLInputElement>(null);
 const merged=rows.some(r=>r.lines.length>1),count=rows.filter(r=>selected.has(r.key)).length;
 useEffect(()=>{if(all.current)all.current.indeterminate=count>0&&count<rows.length},[count,rows.length]);
 function setRow(row:ReceiptFormRow,on:boolean){
  setSelected(old=>{const next=new Set(old);if(on)next.add(row.key);else next.delete(row.key);return next});
  setQty(old=>({...old,...fillRow(row,on)}));
 }
 function setAll(on:boolean){
  setSelected(on?new Set(rows.map(r=>r.key)):new Set());
  setQty(old=>Object.assign({},old,...rows.map(r=>fillRow(r,on))));
 }
 async function submit(event:FormEvent){
  event.preventDefault();if(busy)return;setError("");
  const built=buildReceiptLines(rows,selected,qty);
  if("error" in built){setError(built.error);return}
  await onSubmit({no,date,note:note.trim(),lines:built.lines});
 }
 return <Dialog open size="large" showCloseButton={false} dismissible={!busy} title={title} className="cy-ordering-receipt-dialog" onClose={onClose}
  footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button><button type="submit" form="cy-ordering-receipt-form" className="cy-op-button primary" disabled={busy} aria-busy={busy||undefined}>{submitLabel}</button></div>}>
  <form id="cy-ordering-receipt-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void submit(e)}>
   {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
   <EntryTable label="到貨資料" className="cy-receipt-head">
    <colgroup><col className="cy-receipt-head-erp"/><col className="cy-receipt-head-date"/><col/></colgroup>
    <tbody>
     <tr><th scope="col"><EntryHeading required>ERP 進貨單號</EntryHeading></th><th scope="col"><EntryHeading required>到貨日期</EntryHeading></th><th scope="col"><EntryHeading>備註</EntryHeading></th></tr>
     <tr>
      <td className="cy-receipt-erp-cell"><div className="cy-receipt-erp"><span className="cy-receipt-erp-prefix" aria-hidden="true">341A-</span>
       <Field label="ERP 進貨單號 341A-" required presentation="cell"><input className="cy-ordering-cell" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} value={no} onChange={e=>setNo(e.target.value.trim())}/></Field></div></td>
      <td><Field label="到貨日期" required presentation="cell"><DateInput className="cy-ordering-cell" max="9999-12-31" value={date} onChange={setDate}/></Field></td>
      <td><Field label="備註" presentation="cell"><input className="cy-ordering-cell" maxLength={RECEIPT_NOTE_MAX} value={note} onChange={e=>setNote(e.target.value)}/></Field></td>
     </tr>
    </tbody>
   </EntryTable>
   <div className="cy-op-table-wrap cy-receipt-items-wrap" role="region" aria-label="登記到貨品項" tabIndex={0}><table className="cy-op-table cy-rt cy-ordering-grid cy-ordering-receipt-table cy-receipt-items">
    <colgroup><col className="cy-ordering-receipt-col-select"/><col className="cy-ordering-receipt-col-code"/><col/><col className="cy-ordering-receipt-col-vendor-code"/><col/><col className="cy-ordering-receipt-col-quantity"/><col className="cy-ordering-receipt-col-quantity"/><col className="cy-ordering-receipt-col-quantity"/><col className="cy-ordering-receipt-col-input"/></colgroup>
    <thead><tr>
     <th scope="col" className="is-center" aria-label="選取"><CheckField ref={all} label={<span className="cy-ordering-visually-hidden">全選</span>} data-enter-skip="true" checked={rows.length>0&&count===rows.length} onChange={e=>setAll(e.target.checked)}/></th>
     <th scope="col">品號</th><th scope="col">品名</th><th scope="col">廠商品號</th><th scope="col">廠商品名</th><th scope="col">叫貨數量</th><th scope="col">已到數量</th><th scope="col">{remainingLabel}</th><th scope="col">本次到貨</th>
    </tr></thead>
    <tbody>{rows.map((row,i)=>{
     const on=selected.has(row.key),many=row.lines.length>1,expanded=open.has(row.key),name=row.itemName||row.vendorItemName;
     return <Fragment key={row.key}><tr>
      <td data-label="選取" className="is-center"><CheckField label={<span className="cy-ordering-visually-hidden">選取第 {i+1} 項 {name}</span>} data-enter-skip="true" checked={on} onChange={e=>setRow(row,e.target.checked)}/></td>
      <td data-label="品號" className="cy-mono cy-receipt-text" title={row.itemCode}><span className="cy-receipt-code">
       {many?<ExpandToggle expanded={expanded} label={name+" 各叫貨單分配"} onToggle={()=>setOpen(old=>{const next=new Set(old);if(next.has(row.key))next.delete(row.key);else next.add(row.key);return next})}/>:merged?<span className="cy-receipt-toggle-gap" aria-hidden="true"/>:null}
       <span className="cy-receipt-code-text">{row.itemCode}</span></span></td>
      <td data-label="品名" data-priority="title" className="cy-receipt-text" title={row.itemName}>{row.itemName}</td>
      <td data-label="廠商品號" className="cy-mono cy-receipt-text" title={row.vendorItemCode}>{row.vendorItemCode}</td>
      <td data-label="廠商品名" className="cy-receipt-text" title={row.vendorItemName}>{row.vendorItemName}</td>
      <td data-label="叫貨數量">{rowOrdered(row)}{row.unit}</td><td data-label="已到數量">{rowReceived(row)}</td><td data-label={remainingLabel}>{rowRemaining(row)}</td>
      <td data-label="本次到貨" data-priority="wide"><Field label={"本次到貨數量 第"+(i+1)+"列"} size="s" required={on}><input className="cy-op-input" type="number" min="0" max={rowRemaining(row)} step="any" disabled={!on} value={on?rowTotalText(row,qty):""} onChange={e=>setQty(old=>({...old,...splitRowTotal(row,e.target.value)}))}/></Field></td>
     </tr>
     {many&&expanded?row.lines.map(l=><tr key={l.lineId} className="cy-receipt-sub">
      <td aria-hidden="true"/><td colSpan={7} data-label="叫貨單"><span className="cy-receipt-sub-label">{l.label} 單　剩 {l.remaining}</span></td>
      <td data-label="本次到貨"><Field label={name+" "+l.label+" 單本次到貨"} size="s"><input className="cy-op-input" type="number" min="0" max={l.remaining} step="any" disabled={!on} data-enter-skip="true" value={on?qty[l.lineId]??"":""} onChange={e=>setQty(old=>({...old,[l.lineId]:e.target.value}))}/></Field></td>
     </tr>):null}</Fragment>})}</tbody></table></div>
  </form>
 </Dialog>;
}
