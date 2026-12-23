import {useState,type ReactNode} from "react";
import {ExpandToggle} from "./ExpandToggle";
import "./compact-table.css";

export interface CompactColumn{key:string;label:string;/** 欄頭要放控制項（例如全選）時使用；label 仍是欄位名稱。 */head?:ReactNode;/** px；不給就分配剩餘寬度。 */width?:number;align?:"center"|"right"}
export interface CompactDetail{label:string;value:ReactNode;wide?:boolean}
export interface CompactRow{
 key:string|number;
 /** 這一筆的名稱，給展開鈕的無障礙名稱用。 */
 label:string;
 cells:Readonly<Record<string,ReactNode>>;
 /** 一筆有多個品項時，每個品項佔一列；沒有出現在 lines 的欄位合併儲存格。 */
 lines?:readonly Readonly<Record<string,ReactNode>>[];
 /** 操作放不進欄位時，固定顯示在該筆下面一列。操作不可放進 details（使用者 2026-12-23）。 */
 actions?:ReactNode;
 /** 按 › 才看的其他欄位；空值自動略過。 */
 details?:readonly CompactDetail[];
 /** 取代 details 的自訂展開內容。 */
 expansion?:ReactNode;
 /** 由頁面自己管展開狀態時使用（例如展開要先讀資料）。 */
 expanded?:boolean;onToggle?:()=>void;
 /** 操作紀錄等，開啟時接在該筆下面。 */
 below?:ReactNode;belowId?:string;
 /** 「選一筆」的清單：點整列等於點該筆，列內的按鈕維持各自的動作。 */
 onSelect?:()=>void;
 /** 掛在該筆外層的 data-*，例如拖曳排序的目標。 */
 attributes?:Readonly<Record<`data-${string}`,string|number>>;
 tone?:"danger"|"warning";struck?:boolean;
}
/** 明細下面的加減項與合計：左邊說明、右邊金額。 */
export interface CompactSummary{key:string|number;label:ReactNode;value:ReactNode;total?:boolean}
const empty=(v:ReactNode)=>v===null||v===undefined||v===""||v===false;
/** 兩個短欄位併一列，長欄位（wide）獨佔一列。 */
function detailRows(items:readonly CompactDetail[]){
 const rows:CompactDetail[][]=[];let open:CompactDetail[]|null=null;
 for(const item of items){if(empty(item.value))continue;
  if(item.wide){rows.push([item]);open=null}else if(open){open.push(item);open=null}else{open=[item];rows.push(open)}}
 return rows;
}
/**
 * 手機的緊密表格（使用者 2026-12-23）：欄名只在最上面一次、一筆一列、完整格線。取代一筆一張大卡片。
 * 桌機維持各頁原本的完整表格；這裡只負責手機呈現，資料、權限與操作仍由頁面提供。
 */
export function CompactTable({label,columns,rows,empty:emptyText="沒有資料。",summary}:{label:string;columns:readonly CompactColumn[];rows:readonly CompactRow[];empty?:string;summary?:readonly CompactSummary[]}){
 const [opened,setOpened]=useState<ReadonlySet<string|number>>(new Set());
 const details=rows.map(r=>r.expansion!==undefined||r.onToggle?[]:detailRows(r.details??[]));
 const canExpand=(r:CompactRow,i:number)=>r.expansion!==undefined||!!r.onToggle||details[i].length>0;
 const toggles=rows.some(canExpand),span=columns.length+(toggles?1:0);
 const toggle=(key:string|number)=>setOpened(old=>{const next=new Set(old);if(!next.delete(key))next.add(key);return next});
 const cls=(c:CompactColumn)=>c.align?"is-"+c.align:undefined;
 return <div className="cy-ct-wrap"><table className="cy-ct" aria-label={label}>
  <colgroup>{columns.map(c=><col key={c.key} style={c.width?{width:c.width}:undefined}/>)}{toggles?<col style={{width:28}}/>:null}</colgroup>
  <thead><tr>{columns.map(c=><th key={c.key} scope="col" className={cls(c)}>{c.head??c.label}</th>)}{toggles?<th aria-label="展開"/>:null}</tr></thead>
  {rows.map((r,i)=>{const lines=r.lines?.length?r.lines:[{}],n=lines.length,expandable=canExpand(r,i),open=expandable&&(r.onToggle?!!r.expanded:opened.has(r.key));
   return <tbody key={r.key} {...r.attributes} data-tone={r.tone} className={r.struck?"is-struck":undefined}>
    {lines.map((line,k)=><tr key={k} className={r.onSelect?"is-selectable":undefined} onClick={r.onSelect?event=>{if(!(event.target as Element).closest("button,a,input,select,.cy-ct-toggle"))r.onSelect!()}:undefined}>{columns.map(c=>c.key in line?<td key={c.key} className={cls(c)}>{line[c.key]}</td>:k===0?<td key={c.key} rowSpan={n} className={cls(c)}>{r.cells[c.key]}</td>:null)}
     {toggles&&k===0?<td rowSpan={n} className="cy-ct-toggle">{expandable?<ExpandToggle expanded={open} label={r.label} onToggle={r.onToggle??(()=>toggle(r.key))}/>:null}</td>:null}</tr>)}
    {r.actions?<tr className="cy-ct-actions"><td colSpan={span}><div>{r.actions}</div></td></tr>:null}
    {open?<tr className="cy-ct-detail"><td colSpan={span}>{r.expansion??<table><colgroup><col style={{width:62}}/><col/><col style={{width:62}}/><col/></colgroup><tbody>
     {details[i].map((pair,k)=><tr key={k}>{pair.map((d,x)=>[<th key={"h"+x} scope="row">{d.label}</th>,<td key={"d"+x} colSpan={pair.length===1?3:1}>{d.value}</td>])}</tr>)}</tbody></table>}</td></tr>:null}
    {r.below?<tr className="cy-ct-below" id={r.belowId}><td colSpan={span}>{r.below}</td></tr>:null}
   </tbody>})}
  {!rows.length?<tbody><tr><td colSpan={span} className="cy-ct-empty">{emptyText}</td></tr></tbody>:null}
  {summary?.length?<tbody className="cy-ct-summary">{summary.map(x=><tr key={x.key} className={x.total?"is-total":undefined}><td colSpan={span}><div><span>{x.label}</span><strong>{x.value}</strong></div></td></tr>)}</tbody>:null}
 </table></div>;
}
