import {RowActions,RowActionSlot,rowActionsWidth} from "../../ui/actions/RowActions";
import {useMemo,useState,useRef,type KeyboardEvent} from "react";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {Field} from "../../ui/forms/Field";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {parseStocktakeQuantity,decimalStocktake,type StocktakeDetail,type StocktakeLine,type StocktakeLocationCount} from "../../../shared/stocktake";

type Row={line:StocktakeLine;cell:StocktakeLocationCount};
type LocGroup={key:string;warehouse:string;location:string;rows:Row[]};
type ItemGroup={code:string;name:string;spec:string;locations:LocGroup[]};
type Props={
 detail:StocktakeDetail;search:string;filter:"ALL"|"UNFILLED"|"DIFFERENCE"|"ADDED";
 drafts:Record<string,string>;saving:string|null;conflictKey:string|null;
 onDraft:(key:string,value:string)=>void;
 onSave:(cell:StocktakeLocationCount,force?:boolean)=>void;
 onConflictUseLatest:(cell:StocktakeLocationCount)=>void;
 onHistory:(line:StocktakeLine,cell:StocktakeLocationCount)=>void;
 onDeleteBatch:(line:StocktakeLine)=>void;
 onAddBatch:(itemCode:string,warehouse:string,location:string)=>void;
 onRename:(itemCode:string,warehouse:string,location:string,toLocation:string)=>Promise<boolean>;
};
function InlineLocation({location,label,onSave,onCancel,desktopControls=false}:{location:string;label:string;onSave:(value:string)=>Promise<boolean>;onCancel:()=>void;desktopControls?:boolean}){
 const inputRef=useRef<HTMLInputElement>(null);
 const [value,setValue]=useState(location);
 const [saving,setSaving]=useState(false);
 async function save(input:HTMLInputElement){
  if(saving||!input.reportValidity())return;
  if(value===location){onCancel();return}
  setSaving(true);
  try{if(await onSave(value))onCancel()}finally{setSaving(false)}
 }
 return <div className={"cy-stocktake-inline-location"+(desktopControls?" cy-stocktake-inline-controls":"")}>
  <Field label={label} required size="s"><input ref={inputRef} autoFocus aria-label={label} inputMode="numeric" pattern="[0-9]{4}" maxLength={4}
   value={value} disabled={saving} onFocus={e=>e.currentTarget.select()} onChange={e=>setValue(e.target.value)}
   onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"){e.preventDefault();void save(e.currentTarget)}
    if(e.key==="Escape"&&!saving){e.preventDefault();onCancel()}}}/></Field>
  {desktopControls?<>
   <IconButton variant="table" icon={Icons.check} label="儲存儲位" disabled={saving}
    onClick={()=>{if(inputRef.current)void save(inputRef.current)}}/>
   <IconButton variant="table" icon={Icons.close} label="取消修改儲位" disabled={saving} onClick={onCancel}/>
  </>:<>{saving?<small>儲存中…</small>:null}
   <small>僅修改 WEB，ERP 儲位待人工處理</small></>}
 </div>;
}
const qtySum=(rows:readonly Row[],field:"firstQty"|"recountQty")=>{
 const complete=rows.every(r=>r.cell[field]!==null);
 const total=rows.reduce((sum,r)=>sum+(r.cell[field]===null?0n:parseStocktakeQuantity(r.cell[field]!)),0n);
 return {complete,total:decimalStocktake(total)};
};
export function StocktakeGroupedDetail({detail,search,filter,drafts,saving,conflictKey,
 onDraft,onSave,onConflictUseLatest,onHistory,onDeleteBatch,onAddBatch,onRename}:Props){
 const compact=useCompactLayout();
 const [selectedLocations,setSelectedLocations]=useState<Record<string,string>>({});
 const [renaming,setRenaming]=useState<string|null>(null);
 const locationKey=(code:string,loc:LocGroup)=>JSON.stringify([detail.sheet.sheetNo,code,loc.key]);
 const phase=detail.sheet.status==="COUNTING"?"firstQty":"recountQty";
 const editable=detail.sheet.status==="COUNTING"||detail.sheet.status==="RECOUNTING";
 // ERP book quantities are source batch totals, never individual WEB location quantities.
 const showBookQty=detail.sheet.status!=="COUNTING"&&detail.sheet.status!=="IGNORED";
 const {groups,allRows,bookOwner}=useMemo(()=>{
  const lines=new Map(detail.lines.map(l=>[l.lineKey,l]));
  const allRows=detail.locationCounts.flatMap(cell=>{
   const line=lines.get(cell.sourceLineKey);
   return line?[{line,cell}]:[];
  });
  const all=new Map<string,ItemGroup>();
  const q=search.trim().toLowerCase();
  for(const row of allRows){
   const {line,cell}=row;
   const fields=[line.itemCode,line.itemName,line.spec,line.batch,line.warehouseName,cell.locationCode];
   if(q&&!fields.some(s=>s.toLowerCase().includes(q)))continue;
   if(filter==="ADDED"&&!line.isAdded)continue;
   if(filter==="UNFILLED"&&(line.locked||cell[phase]!==null))continue;
   if(filter==="DIFFERENCE"&&(detail.sheet.status==="COUNTING"||line.bookQty===undefined))continue;
   if(filter==="DIFFERENCE"&&line.bookQty!==undefined){
    const siblings=allRows.filter(r=>r.line.lineKey===line.lineKey);
    if(!siblings.every(r=>r.cell.firstQty!==null))continue;
    const sum=qtySum(siblings,phase==="firstQty"?"firstQty":line.locked?"firstQty":"recountQty");
    if(parseStocktakeQuantity(sum.total)===parseStocktakeQuantity(line.bookQty))continue;
   }
   let group=all.get(line.itemCode);
   if(!group){group={code:line.itemCode,name:line.itemName,spec:line.spec,locations:[]};all.set(line.itemCode,group)}
   const key=line.warehouseName+"|"+cell.locationCode;
   let loc=group.locations.find(l=>l.key===key);
   if(!loc){loc={key,warehouse:line.warehouseName,location:cell.locationCode,rows:[]};group.locations.push(loc)}
   loc.rows.push(row);
  }
  for(const group of all.values()){
   group.locations.sort((a,b)=>a.location.localeCompare(b.location));
   for(const loc of group.locations)loc.rows.sort((a,b)=>a.line.batch.localeCompare(b.line.batch)||a.line.lineKey.localeCompare(b.line.lineKey));
  }
  // A batch spread over several WEB locations carries the same ERP total on each row; it is shown on one
  // location only (the first by location code, independent of filters) so it never reads as doubled (user 2026-11-09).
  const bookOwner=new Map<string,Row>();
  for(const row of allRows){const owner=bookOwner.get(row.line.lineKey);
   if(!owner||row.cell.locationCode.localeCompare(owner.cell.locationCode)<0)bookOwner.set(row.line.lineKey,row)}
  return {groups:[...all.values()].sort((a,b)=>a.code.localeCompare(b.code)),allRows,bookOwner};
 },[detail,search,filter,phase]);
 /** ERP 帳面數量 cell: the number on its owning location, elsewhere a pointer to that location. */
 const bookQty=(r:Row)=>{const owner=bookOwner.get(r.line.lineKey);
  return !owner||owner.cell.id===r.cell.id?(r.line.bookQty??"—")
   :<span className="cy-stocktake-book-elsewhere" title={"同一批號的 ERP 帳面合計只顯示在儲位 "+(owner.cell.locationCode||"未指定儲位")}>見 {owner.cell.locationCode||"未指定儲位"}</span>};
 const counts=(rows:Row[])=>{
  const required=phase==="firstQty"?rows:rows.filter(r=>!r.line.locked);
  return {total:required.length,done:required.filter(r=>r.cell[phase]!==null).length};
 };
 const editor=(r:Row,showUnit=true)=>{
  const id=String(r.cell.id),displayPhase=phase==="recountQty"&&r.line.locked?"firstQty":phase;
  const value=drafts[id]??r.cell[displayPhase]??"";
  const disabled=!editable||r.line.locked||saving===id;
  const next=(event:KeyboardEvent<HTMLInputElement>)=>{
   if(event.key!=="Enter"||event.nativeEvent.isComposing)return;
   event.preventDefault();onSave(r.cell);
   const inputs=Array.from(event.currentTarget.closest(".cy-stocktake-lines")?.querySelectorAll<HTMLInputElement>("input[data-stocktake-qty]:not([disabled])")??[]);
   inputs[inputs.indexOf(event.currentTarget)+1]?.focus();
  };
  return <div className="cy-stocktake-cell-editor">
   <input data-stocktake-qty type="text" inputMode="decimal" className="cy-ordering-cell"
    value={value} placeholder="未填" disabled={disabled}
    aria-label={(displayPhase==="firstQty"?"初盤":"複盤")+"："+r.line.itemCode+" 儲位 "+(r.cell.locationCode||"未指定")+" 批號 "+(r.line.batch||"無")}
    onChange={e=>onDraft(id,e.target.value)} onBlur={()=>onSave(r.cell)} onKeyDown={next}/>
   {showUnit?<small>{r.line.unit||"—"}</small>:null}
  </div>;
 };
 const conflictActions=(r:Row)=>conflictKey===String(r.cell.id)?<div className="cy-notice cy-notice-warning" role="alert">
    此儲位數量已被其他人修改。
    <button className="cy-op-button compact" type="button" onClick={()=>onConflictUseLatest(r.cell)}>採用最新結果</button>
    <button className="cy-op-button compact" type="button" onClick={()=>onSave(r.cell,true)}>覆蓋為我的數量</button>
   </div>:null;
 const actions=(r:Row)=><div className="cy-stocktake-cell-actions">
  <IconButton variant="table" icon={Icons.history} label="修改紀錄" onClick={()=>onHistory(r.line,r.cell)}/>{conflictActions(r)}
 </div>;
 const deleteBatchButton=(r:Row)=>r.line.isAdded&&editable&&!r.line.locked?
  <IconButton variant="table" tone="danger" icon={Icons.remove}
   label={"刪除批號 "+(r.line.batch||"無")} onClick={()=>onDeleteBatch(r.line)}/>:null;
 if(!groups.length)return <p className="cy-op-empty">目前沒有符合篩選的盤點列。</p>;
 if(!compact)return <div className="cy-stocktake-lines cy-stocktake-desktop-list">
  <div className="cy-ordering-grid-scroll"><table className={"cy-ordering-grid cy-group-table cy-stocktake-grouped-table cy-stocktake-list-table"+(showBookQty?" cy-stocktake-show-book":"")}>
   <colgroup><col style={{width:"8%"}}/><col/>{(showBookQty?[12,9,16,11,9,9,4]:[14,9,18,12,9,4]).map((width,i)=><col key={i} style={{width:width+"%"}}/>)}<col style={{width:rowActionsWidth(2)}}/></colgroup>
   <thead><tr><th scope="col">品號</th><th scope="col">品名</th><th scope="col">規格</th><th scope="col">庫別</th><th scope="col">儲位</th>
    <th scope="col">批號</th>{showBookQty?<th scope="col" title="ERP 帳面數量為原始批號合計，不是單一儲位數量">ERP 帳面數量</th>:null}
    <th scope="col">{phase==="firstQty"?"初盤數量":"複盤數量"}</th><th scope="col">單位</th><th scope="col" className="is-center">操作</th></tr></thead>
   {groups.map(group=>{
    const itemRows=group.locations.reduce((n,loc)=>n+loc.rows.length,0);
    return <tbody key={group.code}>{group.locations.flatMap((loc,li)=>loc.rows.map((r,i)=><tr key={r.cell.id}>
     {li===0&&i===0?<><td rowSpan={itemRows}>{group.code}</td><td rowSpan={itemRows}>{group.name}</td><td rowSpan={itemRows}>{group.spec||"—"}</td></>:null}
     {i===0?<><td rowSpan={loc.rows.length}>{loc.warehouse}</td><td rowSpan={loc.rows.length} className="cy-stocktake-list-location">
      <div className="cy-stocktake-list-location-content">
       {renaming===locationKey(group.code,loc)?<InlineLocation desktopControls key={loc.key} location={loc.location} label={group.code+" 新四碼儲位"}
        onCancel={()=>setRenaming(null)} onSave={value=>onRename(group.code,loc.warehouse,loc.location,value)}/>:
        <><strong>{loc.location||"未指定儲位"}</strong>{editable&&!r.line.locked?<IconButton variant="table" icon={Icons.edit} label="修改儲位"
         onClick={()=>setRenaming(locationKey(group.code,loc))}/>:null}</>}
       {editable&&!r.line.locked&&r.line.batch?<button className="cy-op-button compact cy-stocktake-list-add" type="button"
        onClick={()=>onAddBatch(group.code,loc.warehouse,loc.location)}>新增批號</button>:null}
      </div>
     </td></>:null}
     <td>{r.line.batch||"無"}</td>
     {showBookQty?<td className="cy-stocktake-list-book-qty" title="ERP 原始批號帳面合計，非單一儲位數量">{bookQty(r)}</td>:null}
     <td>{editor(r,false)}{conflictActions(r)}</td><td className="cy-stocktake-list-unit">{r.line.unit||"—"}</td><td><RowActions><IconButton variant="table" icon={Icons.history} label="修改紀錄" onClick={()=>onHistory(r.line,r.cell)}/>{deleteBatchButton(r)??<RowActionSlot/>}</RowActions></td>
    </tr>))}</tbody>;
   })}
  </table></div>
 </div>;
 return <div className="cy-stocktake-lines">
  {groups.map(group=>{
   const groupRows=allRows.filter(row=>row.line.itemCode===group.code);
   const progress=counts(groupRows);
   const locked=phase==="recountQty"&&groupRows.length>0&&groupRows.every(row=>row.line.locked);
   const state=progress.total===0?"none":progress.done===0?"none":progress.done===progress.total?"done":"partial";
   const picked=selectedLocations[group.code];
   // First visit: the first location still to fill (spec §5.4), else the first one.
   const selected=group.locations.find(l=>l.key===picked)
     ??group.locations.find(l=>{const p=counts(l.rows);return p.done<p.total})??group.locations[0];
   const warehouses=new Set(group.locations.map(l=>l.warehouse)).size>1;
   if(!selected)return null;
   const parent=selected.rows[0].line;
   const itemHeader=<div className="cy-stocktake-group-heading">
    <div><strong>{group.code} {group.name}</strong><small>{group.spec||"—"}</small></div>
    <span>{locked?"已核對":progress.done+"/"+progress.total+" 已填"}</span>
   </div>;
   const chosen=group.locations;
   if(compact)return <section key={group.code} className="cy-stocktake-item-card" data-progress={locked?"done":state}>
    {itemHeader}
    <div className="cy-stocktake-location-heading"><strong>選擇儲位</strong>
     {editable&&!parent.locked?<IconButton variant="table" icon={Icons.edit} label="修改儲位"
      onClick={()=>setRenaming(locationKey(group.code,selected))}/>:null}
    </div>
    <div className="cy-stocktake-location-switch" role="group" aria-label={group.code+" 儲位"}>
     {chosen.map(loc=>{const p=counts(loc.rows);if(renaming===locationKey(group.code,loc))return <InlineLocation key={loc.key} location={loc.location}
      label={group.code+" 新四碼儲位"} onCancel={()=>setRenaming(null)} onSave={async value=>{
       const ok=await onRename(group.code,loc.warehouse,loc.location,value);
       if(ok)setSelectedLocations(v=>({...v,[group.code]:loc.warehouse+"|"+value}));return ok;
      }}/>;return <button type="button" key={loc.key}
      className={"cy-op-button compact"+(loc.key===selected.key?" active":"")}
      aria-pressed={loc.key===selected.key} onClick={()=>setSelectedLocations(s=>({...s,[group.code]:loc.key}))}>
      <strong>{warehouses?loc.warehouse+" ":""}{loc.location||"未指定儲位"}</strong>
      <small>{p.total===0?"已核對":p.done+"/"+p.total+" 已填"}</small>
     </button>})}
    </div>
    <div className="cy-stocktake-batch-rows">
     {selected.rows.map(r=><div className="cy-stocktake-batch-row" key={r.cell.id}>
      <div className="cy-stocktake-batch-context">
       <div className="cy-stocktake-batch-name cy-stocktake-batch-inline"><span>批號 {r.line.batch||"無"}</span>{deleteBatchButton(r)}</div>
       {showBookQty?<small className="cy-stocktake-book-mobile">ERP 帳面數量（批號合計）：<strong>{bookQty(r)}</strong></small>:null}
      </div>
      {editor(r)}
     </div>)}
    </div>
    <div className="cy-stocktake-group-footer">
     {editable&&!parent.locked&&selected.rows.some(r=>r.line.batch)?
      <button className="cy-op-button compact" type="button" onClick={()=>onAddBatch(group.code,selected.warehouse,selected.location)}>＋ 新增批號</button>:<span/>}
     <small>儲位小計 {qtySum(selected.rows,locked?"firstQty":phase).total}{qtySum(selected.rows,locked?"firstQty":phase).complete?"":"（尚未填完）"}</small>
    </div>
    <details className="cy-stocktake-mobile-actions">
     <summary>修改紀錄</summary>
     {selected.rows.map(r=><div key={r.cell.id} className="cy-stocktake-mobile-action-row">
      <small>批號 {r.line.batch||"無"}</small>{actions(r)}
     </div>)}
    </details>
   </section>;
   return null;
  })}
 </div>;
}
