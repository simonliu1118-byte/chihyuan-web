import type {OrderingPendingLine} from "./ordering";
export interface BatchReceiptOrder {orderId:number;version:number;sentAt:string;lines:OrderingPendingLine[]}
export interface MergedRow {key:string;itemCode:string;itemName:string;unit:string;lines:(OrderingPendingLine&{sentAt:string})[];remaining:number}

export const shortDate=(value:string)=>value.slice(5,10).replace("-","/");
export const num=(value:string|undefined)=>{const n=Number(value);return Number.isFinite(n)&&n>0?n:0};
/** Same item in several orders of one source becomes one row; its lines are ordered oldest order first. */
export function mergeBatchRows(orders:readonly BatchReceiptOrder[]):MergedRow[]{
 const rows=new Map<string,MergedRow>();
 const oldestFirst=[...orders].sort((a,b)=>a.sentAt.localeCompare(b.sentAt)||a.orderId-b.orderId);
 for(const order of oldestFirst)for(const line of order.lines){
  const key=(line.itemCode?"C:"+line.itemCode:"N:"+(line.itemName||line.vendorItemName||""))+"|"+line.unit;
  const row=rows.get(key)??{key,itemCode:line.itemCode,itemName:line.itemName||line.vendorItemName||"",unit:line.unit,lines:[],remaining:0};
  row.lines.push({...line,sentAt:order.sentAt});row.remaining+=line.remaining;rows.set(key,row);
 }
 return [...rows.values()];
}
/** 先叫先到: fill the oldest order's line first, then the next. */
export function allocateOldestFirst(total:number,lines:readonly {lineId:number;remaining:number}[]):Record<number,number>{
 let left=Math.max(0,total);const out:Record<number,number>={};
 for(const line of lines){const take=Math.min(left,line.remaining);out[line.lineId]=take;left-=take}
 return out;
}

