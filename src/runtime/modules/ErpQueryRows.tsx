import { useState, type ReactNode } from "react";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { CompactTable, type CompactColumn, type CompactDetail } from "../../ui/data/CompactTable";
import { formatDate, formatDateTime } from "../../ui/foundation/format";

/** Strictly interpret date-only and ISO timestamps as display fields, never mutate query values. */
const displayCell = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v)
  : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v) ? formatDateTime(v) : v;

/** 手機欄寬與短欄名；沒列到的欄位分配剩餘寬度。 */
const PHONE:Record<string,Omit<CompactColumn,"key"|"label">&{label?:string}>={
  品號:{width:72},客戶代號:{width:72,label:"代號"},廠商代號:{width:72,label:"代號"},單位:{width:38,align:"center"},數量:{width:44,align:"right"},庫存數量:{width:48,align:"right",label:"庫存"},
  標準售價:{width:58,align:"right",label:"售價"},金額:{width:82,align:"right"},入庫日:{width:94},有效日期:{width:94},日期:{width:94},未收帳款:{width:80,align:"right",label:"未收"},庫別:{width:50},入出別:{width:44},異動數量:{width:52,align:"right",label:"數量"},儲位:{width:70},
};
/** One result source, with one mounted presentation (phone: CompactTable) and shared pagination. */
export function ErpQueryRows({ label, columns, rows, onItemSelect, disabled = false, phoneColumns, phoneDetails, phoneEmptyDetails=false, cell, tableMode="adaptive", columnWidths, numericColumns=[] }:{
  label:string; columns:readonly string[]; rows:readonly (readonly string[])[];
  onItemSelect?:(itemNo:string)=>void; disabled?:boolean; /** 手機直接顯示的欄位，其餘按 › 看；不給就全部顯示。 */ phoneColumns?:readonly number[];
  /** 手機展開時接在其餘欄位後面的補充，例如憑證的日期與金額。 */ phoneDetails?:(rowIndex:number)=>readonly CompactDetail[];
  /** 手機展開時，沒有資料的欄位也列出「—」。 */ phoneEmptyDetails?:boolean;
  tableMode?:"adaptive"|"shared"; columnWidths?:readonly string[]; numericColumns?:readonly number[];
  /** A cell drawn by the caller (e.g. clickable 憑證); undefined keeps the text. */
  cell?:(rowIndex:number, columnIndex:number)=>ReactNode|undefined;
}) {
  const compact=useCompactLayout(),shared=tableMode==="shared",[selectedPage,setPage]=useState(0);
  const size=25,pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(selectedPage,pages-1);
  const start=page*size,visible=rows.slice(start,start+size);
  const value=(row:readonly string[],index:number,rowIndex:number)=>cell?.(rowIndex,index) ?? (index===0&&onItemSelect
    ? <button type="button" className="cy-erp-item-link" disabled={disabled} onClick={()=>onItemSelect(row[0])}>{row[0]}</button> : displayCell(row[index])||"—");
  const onPhone=phoneColumns??columns.map((_,i)=>i);
  return <div className="cy-erp-result-list" role="region" aria-label={label}>
    {compact ? <CompactTable label={label} columns={onPhone.map(i=>{const name=columns[i];return {key:name,label:name,...PHONE[name]}})}
      rows={visible.map((row,index)=>({key:start+index,label:displayCell(row[onPhone[0]]),onSelect:onItemSelect&&!disabled?()=>onItemSelect(row[0]):undefined,cells:Object.fromEntries(onPhone.map(i=>[columns[i],value(row,i,start+index)])),
        details:[...columns.flatMap((name,i)=>onPhone.includes(i)||!row[i]&&!phoneEmptyDetails?[]:[{label:name,value:value(row,i,start+index),wide:row[i].length>10}]),...(phoneDetails?.(start+index)??[])]}))}/> : <div className="cy-erp-table-scroller"><table className={shared?"cy-op-table":"cy-erp-warehouse"}>
      {shared&&columnWidths?<colgroup>{columns.map((name,i)=><col key={name} style={columnWidths[i]&&columnWidths[i]!=="auto"?{width:columnWidths[i]}:undefined}/>)}</colgroup>:null}
      <thead><tr>{columns.map((name,i)=><th scope="col" key={name} className={shared&&numericColumns.includes(i)?"num":undefined}>{name}</th>)}</tr></thead>
      <tbody>{visible.map((row,rowIndex)=><tr key={start+rowIndex}>{columns.map((name,index)=><td key={name} className={shared&&numericColumns.includes(index)?"num":undefined}>{value(row,index,start+rowIndex)}</td>)}</tr>)}</tbody>
    </table></div>}
    {pages>1 ? <nav className="cy-erp-pagination" aria-label={label+"分頁"}>
      <button className="cy-op-button" type="button" disabled={page===0} onClick={()=>setPage(page-1)}>上一頁</button>
      <span role="status">{start+1}～{Math.min(start+size,rows.length)}／{rows.length} 筆</span>
      <button className="cy-op-button" type="button" disabled={page===pages-1} onClick={()=>setPage(page+1)}>下一頁</button>
    </nav> : null}
  </div>;
}
