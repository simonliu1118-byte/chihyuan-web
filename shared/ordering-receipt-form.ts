import {allocateOldestFirst,mergeBatchRows,num,type BatchReceiptOrder} from "./ordering-batch";

/**
 * One 登記到貨 / 修改到貨 form, shared by a single order and the cross-order batch (user 2026-12-05).
 * A row is what the member sees; a merged row (same item in several orders) holds one line per order,
 * oldest order first, and its 本次到貨 total is split over them by 先叫先到.
 */
export interface ReceiptFormLine {lineId:number;orderId:number;/** 「11/03」 for a merged row's order. */label:string;ordered:number;received:number;remaining:number;/** Edit mode: what this receipt already holds. */initial?:number}
export interface ReceiptFormRow {key:string;itemCode:string;itemName:string;vendorItemCode:string;vendorItemName:string;unit:string;lines:ReceiptFormLine[]}
export type ReceiptQuantities=Record<number,string>;
export interface ReceiptFormLineOut {orderId:number;lineId:number;quantity:number}

const short=(value:string)=>value.slice(5,10).replace("-","/");
/** The batch rows of one source: the same item in several orders becomes one row. */
export function batchFormRows(orders:readonly BatchReceiptOrder[]):ReceiptFormRow[]{
 return mergeBatchRows(orders).map(row=>{
  const first=row.lines[0];
  return {key:row.key,itemCode:row.itemCode,itemName:row.itemName,unit:row.unit,vendorItemCode:first.vendorItemCode??"",vendorItemName:first.vendorItemName??"",
   lines:row.lines.map(l=>({lineId:l.lineId,orderId:l.orderId,label:short(l.sentAt),ordered:l.quantity,received:l.received,remaining:l.remaining}))};
 });
}
export const rowRemaining=(row:ReceiptFormRow)=>row.lines.reduce((sum,l)=>sum+l.remaining,0);
export const rowOrdered=(row:ReceiptFormRow)=>row.lines.reduce((sum,l)=>sum+l.ordered,0);
export const rowReceived=(row:ReceiptFormRow)=>row.lines.reduce((sum,l)=>sum+l.received,0);
export const rowTotal=(row:ReceiptFormRow,qty:ReceiptQuantities)=>row.lines.reduce((sum,l)=>sum+num(qty[l.lineId]),0);
/** What the 本次到貨 box of a row shows: empty until something is filled in. */
export const rowTotalText=(row:ReceiptFormRow,qty:ReceiptQuantities)=>row.lines.every(l=>!qty[l.lineId])?"":String(rowTotal(row,qty));

/** Ticking a row fills its remaining (edit mode: what the receipt held); unticking clears. */
export function fillRow(row:ReceiptFormRow,on:boolean):ReceiptQuantities{
 return Object.fromEntries(row.lines.map(l=>[l.lineId,on?String(l.initial??l.remaining):""]));
}
/** A typed total for a merged row: oldest order first; whatever exceeds the remaining goes on the last line so validation still sees it. */
export function splitRowTotal(row:ReceiptFormRow,value:string):ReceiptQuantities{
 if(row.lines.length===1)return {[row.lines[0].lineId]:value};
 if(value==="")return Object.fromEntries(row.lines.map(l=>[l.lineId,""]));
 const total=num(value),split=allocateOldestFirst(total,row.lines),given=row.lines.reduce((sum,l)=>sum+(split[l.lineId]??0),0);
 const last=row.lines[row.lines.length-1];
 return Object.fromEntries(row.lines.map(l=>[l.lineId,String((split[l.lineId]??0)+(l===last?Math.max(0,total-given):0))]));
}
/** Validates the selected rows and returns the lines to send (zero or empty lines are an error, never silently dropped). */
export function buildReceiptLines(rows:readonly ReceiptFormRow[],selected:ReadonlySet<string>,qty:ReceiptQuantities):{error:string}|{lines:ReceiptFormLineOut[]}{
 const chosen=rows.filter(r=>selected.has(r.key));
 if(!chosen.length)return {error:"請至少勾選一項"};
 const out:ReceiptFormLineOut[]=[];
 for(const row of chosen){
  if(!(rowTotal(row,qty)>0))return {error:"已勾選的項目本次到貨須大於 0"};
  for(const line of row.lines){
   const raw=qty[line.lineId]??"",value=raw===""?0:Number(raw);
   if(!Number.isFinite(value)||value<0)return {error:"本次到貨數量不正確"};
   if(value>line.remaining)return {error:"本次到貨不可超過剩餘數量"};
   if(value>0)out.push({orderId:line.orderId,lineId:line.lineId,quantity:value});
  }
 }
 return {lines:out};
}
