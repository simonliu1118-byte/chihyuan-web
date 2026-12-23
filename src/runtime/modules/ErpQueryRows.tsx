import { useState, type ReactNode } from "react";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { formatDate, formatDateTime } from "../../ui/foundation/format";

/** Strictly interpret date-only and ISO timestamps as display fields, never mutate query values. */
const displayCell = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v)
  : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v) ? formatDateTime(v) : v;

/** 手機第一眼就認得的欄位：不印欄名。 */
const LEAD_FIELDS:ReadonlySet<string>=new Set(["品號","品名","客戶代號","客戶簡稱","廠商代號","廠商簡稱","庫別","庫別名稱"]);

/** One result source, with one mounted table/card presentation and shared pagination. */
export function ErpQueryRows({ label, columns, rows, onItemSelect, disabled = false, summaryColumns, cell, tableMode="adaptive", columnWidths, numericColumns=[] }:{
  label:string; columns:readonly string[]; rows:readonly (readonly string[])[];
  onItemSelect?:(itemNo:string)=>void; disabled?:boolean; summaryColumns?:readonly number[];
  tableMode?:"adaptive"|"shared"; columnWidths?:readonly string[]; numericColumns?:readonly number[];
  /** A cell drawn by the caller (e.g. clickable 憑證); undefined keeps the text. */
  cell?:(rowIndex:number, columnIndex:number)=>ReactNode|undefined;
}) {
  const compact=useCompactLayout(),shared=tableMode==="shared",[selectedPage,setPage]=useState(0);
  const size=25,pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(selectedPage,pages-1);
  const start=page*size,visible=rows.slice(start,start+size);
  const value=(row:readonly string[],index:number,rowIndex:number)=>cell?.(rowIndex,index) ?? (index===0&&onItemSelect
    ? <button type="button" className="cy-erp-item-link" disabled={disabled} onClick={()=>onItemSelect(row[0])}>{row[0]}</button> : displayCell(row[index])||"—");
  const fields=(row:readonly string[],rowIndex:number)=><dl>{columns.map((name,index)=>row[index]===""?null:<div key={name} data-field={name} data-lead={LEAD_FIELDS.has(name)||undefined}>{LEAD_FIELDS.has(name)?null:<dt>{name}</dt>}<dd>{value(row,index,rowIndex)}</dd></div>)}</dl>;
  return <div className="cy-erp-result-list" role="region" aria-label={label}>
    {compact ? <div className="cy-erp-row-cards">{visible.map((row,index)=><article className="cy-erp-row-card" key={start+index}>
      {summaryColumns&&!shared ? <details><summary>{summaryColumns.map(index=>displayCell(row[index])||"—").join(" · ")}</summary>{fields(row,start+index)}</details> : fields(row,start+index)}
    </article>)}</div> : <div className="cy-erp-table-scroller"><table className={shared?"cy-op-table":"cy-erp-warehouse"}>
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
