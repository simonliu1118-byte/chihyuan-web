import { RecordActions } from "../../ui/actions/RecordActions";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {apiRequest,ApiClientError} from "../../api/client";
import {Field,FormSection} from "../../ui/forms/Field";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {Dialog} from "../../ui/overlays/Dialog";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {useFeedback,useFeedbackMessage} from "../../ui/feedback/FeedbackProvider";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {ResultRow} from "../../ui/data/ResultRow";
import {DataViewToolbar} from "../../ui/data/DataViewToolbar";
import {FilterMenu,NO_PERIOD} from "../../ui/data/FilterMenu";
import {ListTools} from "../../ui/data/ListTools";
import {statusSection} from "../../ui/data/list-filters";
import {formatDate,formatDateTime} from "../../ui/foundation/format";
import type {StatusTone} from "./status-flow";
import {enterAdvancesFields,enterAdvancesThenSubmits} from "../../ui/foundation/enter-advance";
import {Loading} from "../../ui/feedback/Loading";
import {useErpJob} from "./useErpJob";
import {ErpJobStatus} from "./ErpJobStatus";
import {STOCKTAKE_LABELS,stocktakeAggregateLines,stocktakeWriteRows,
 type StocktakeDetail,type StocktakeLine,type StocktakeLocationCount,type StocktakeSheet,type StocktakeStatus} from "../../../shared/stocktake";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {CompactTable} from "../../ui/data/CompactTable";
import {MasterDetailBack,MasterDetailEmpty,useMasterDetailPane} from "../../ui/layout/MasterDetail";
import "./erp-item-query.css";
import {StocktakeGroupedDetail} from "./StocktakeGroupedDetail";
import {StocktakeRecordsDialog} from "./StocktakeRecordsDialog";

const ROOT="/api/business/store/stocktake";
const call=<T,>(path:string,method="GET",json?:unknown)=>apiRequest<T>(ROOT+path,{method,json});
const errorOf=(error:unknown)=>error instanceof Error?error.message:"盤點操作失敗";
const isAdmin=(role:string)=>role==="ADMIN"||role==="SUPER_ADMIN";
type LineHistory={id:number;field:string;beforeValue:string|null;afterValue:string|null;memberId:number;actorName:string;at:string};
type StoredWriteResult={
 error?:string;
 results?:{key:string;ok:boolean;message:string}[];
 mismatches?:{key:string;seq:string|null;itemCode:string;batch:string;expected:string;actual:string}[];
};
function writeFailure(value:unknown):StoredWriteResult|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 return value as StoredWriteResult;
}
const date=(iso:string|null)=>formatDateTime(iso);
const STOCKTAKE_STATUS_TONE:Record<StocktakeStatus,StatusTone>={
 IGNORED:"neutral",COUNTING:"info",RECOUNTING:"warning",WRITING:"info",WRITE_FAILED:"danger",ERP_CONFIRMED:"success"
};

const SHEET_STATUSES=["COUNTING","RECOUNTING","WRITING","WRITE_FAILED","ERP_CONFIRMED"] as const;
const sheetDateLabel=(s:StocktakeSheet)=>s.sheetDate?formatDate(s.sheetDate)+"盤點":"尚無日期";
/** 清單標籤只有 62px 寬：這兩個狀態去掉空格、縮成 11px 才放得下一行；明細標題仍用完整文字。 */
const LIST_STATUS_LABELS:Partial<Record<StocktakeSheet["status"],string>>={WRITING:"寫回ERP中",ERP_CONFIRMED:"ERP已確認"};
export function StoreStocktake({role}:{role:string}){
 const manager=isAdmin(role);
 const compact=useCompactLayout(),pane=useMasterDetailPane();
 const [sheetSearch,setSheetSearch]=useState(""),[sheetStatus,setSheetStatus]=useState<readonly string[]>([]),[sheetPeriod,setSheetPeriod]=useState(NO_PERIOD);
 const [sheets,setSheets]=useState<StocktakeSheet[]|null>(null);
 const [ignored,setIgnored]=useState<{sheetNo:string;createdAt:string}[]>([]);

 const [selected,setSelected]=useState<string|null>(null);
 const [detail,setDetail]=useState<StocktakeDetail|null>(null),[failedSheet,setFailedSheet]=useState<string|null>(null);
 const [search,setSearch]=useState("");
 const [filter,setFilter]=useState<"ALL"|"UNFILLED"|"DIFFERENCE"|"ADDED">("ALL");
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const [saving,setSaving]=useState<string|null>(null);
 const inFlightSave=useRef(new Set<string>());
 const [conflict,setConflict]=useState<{key:string;quantity:string}|null>(null);
 const [history,setHistory]=useState<{line:StocktakeLine;cell:StocktakeLocationCount;rows:LineHistory[]}|null>(null);
 const [ignoreForm,setIgnoreForm]=useState<string|null>(null);
 const [batchForm,setBatchForm]=useState<{itemCode:string;warehouseName:string;locationCode:string;batch:string;quantity:string}|null>(null);
 const [manualOpen,setManualOpen]=useState(false);
 const [recordsOpen,setRecordsOpen]=useState(false);
 type ManualRow={locationCountId:number;lineKey:string;itemCode:string;batch:string;isAdded:number;
  warehouseName:string;erpLocationCode:string;locationCode:string;verifiedAt:string|null;verifiedBy:number|null};
 const [manualRows,setManualRows]=useState<ManualRow[]>([]);
 const [busy,setBusy]=useState(false);
 const [,setFeedbackMessage,reportError]=useFeedbackMessage<string|null>(null);
 const notify=useFeedback();
 const setMessage=useCallback((value:string)=>{setFeedbackMessage(value);notify(value,"盤點通知",{replace:true})},[setFeedbackMessage,notify]);
 const {confirm,confirmationDialog}=useConfirmation();
 const job=useErpJob({route:"store",key:"STOCKTAKE",label:"門市庫存盤點",types:["STOCKTAKE_SYNC","STOCKTAKE_WRITE"]});
 const lastJob=useRef<string|null>(null);
 const draftRef=useRef(drafts);draftRef.current=drafts;
 const selectedRef=useRef(selected);selectedRef.current=selected;

 const loadSheets=useCallback(async()=>{
   const [normal,excluded]=await Promise.all([call<StocktakeSheet[]>(""),manager?call<{sheetNo:string;createdAt:string}[]>("?ignored=true"):Promise.resolve([])]);
   setSheets(normal);setIgnored(excluded);
   if(selectedRef.current&&!normal.some(s=>s.sheetNo===selectedRef.current)){
    selectedRef.current=null;setSelected(null);setDetail(null);setDrafts({});setConflict(null);
    setBatchForm(null);setManualOpen(false);setHistory(null);
   }
 },[manager]);
 const detailRef=useRef<StocktakeDetail|null>(null);detailRef.current=detail;
 const loadDetail=useCallback(async(sheet:string,incremental=false):Promise<StocktakeDetail>=>{
   const previous=incremental&&detailRef.current?.sheet.sheetNo===sheet?detailRef.current:null;
   const suffix=previous?"?since="+previous.sheet.version:"";
   const d=await call<StocktakeDetail & {removedKeys?:string[]}>("/"+encodeURIComponent(sheet)+suffix);
   // A re-read from ERP replaces every line and a status change (confirm, ERP write) changes many:
   // neither leaves per-line revisions or tombstones, so the whole sheet is read again.
   if(previous&&(d.sheet.detailReadAt!==previous.sheet.detailReadAt||d.sheet.status!==previous.sheet.status))
     return loadDetailRef.current(sheet);
   if(selectedRef.current===sheet){
     setDetail(current=>{
       if(!previous||!current||current.sheet.sheetNo!==sheet)return d;
       if(current.sheet.version>d.sheet.version)return current; // slower responses must not roll back newer edits
       if(current.sheet.version===d.sheet.version&&d.lines.length===0&&d.locationCounts.length===0&&(d.removedKeys?.length??0)===0)return current; // no React redraw for idle polls
       const removed=new Set(d.removedKeys??[]);
       const changed=new Map(d.lines.map(l=>[l.lineKey,l]));
       const merged=current.lines.filter(l=>!removed.has(l.lineKey)).map(l=>changed.get(l.lineKey)??l);
       const known=new Set(merged.map(l=>l.lineKey));
       for(const line of d.lines)if(!known.has(line.lineKey))merged.push(line);
       const changedCells=new Map(d.locationCounts.map(cell=>[cell.id,cell]));
       const cells=current.locationCounts.filter(cell=>!removed.has(cell.sourceLineKey)).map(cell=>changedCells.get(cell.id)??cell);
       const knownIds=new Set(cells.map(cell=>cell.id));
       for(const cell of d.locationCounts)if(!knownIds.has(cell.id))cells.push(cell);
       return {sheet:d.sheet,lines:merged,locationCounts:cells};
     });
   }
   return d;
 },[]);
 const loadDetailRef=useRef(loadDetail);loadDetailRef.current=loadDetail;
 useEffect(()=>{void loadSheets().catch(e=>reportError(errorOf(e)))},[loadSheets,reportError]);
 useEffect(()=>{if(!selected){setDetail(null);setDrafts({});setConflict(null);return;}
   setDetail(null);setDrafts({});setConflict(null);setFailedSheet(null);
   void loadDetail(selected).catch(e=>{if(selectedRef.current===selected)setFailedSheet(selected);reportError(errorOf(e))});
 },[selected,loadDetail,reportError]);
 const active=()=>document.visibilityState==="visible"&&
   (document.querySelector(".cy-store-stocktake")?.getClientRects().length??0)>0;
 useEffect(()=>{
   const summary=window.setInterval(()=>{if(active())void loadSheets().catch(()=>undefined)},30000);
   return()=>window.clearInterval(summary);
 },[loadSheets]);
 useEffect(()=>{if(!selected)return;
   const details=window.setInterval(()=>{if(active())void loadDetail(selected,true).catch(()=>undefined)},10000);
   return()=>window.clearInterval(details);
 },[selected,loadDetail]);
 useEffect(()=>{
   if(!job.result||job.result.id===lastJob.current)return;
   if(job.result.status==="QUEUED"||job.result.status==="RUNNING")return;
   lastJob.current=job.result.id;

   void loadSheets().then(()=>selectedRef.current?loadDetail(selectedRef.current):null).catch(()=>undefined);
 },[job.result,loadSheets,loadDetail]);

 const currentSheet=detail?.sheet;
 const sheetCounts:Record<string,number>={};for(const sh of sheets??[])sheetCounts[sh.status]=(sheetCounts[sh.status]??0)+1;
 const shownSheets=(sheets??[]).filter(sh=>{const q=sheetSearch.trim().toLowerCase(),day=sh.sheetDate??"";
  if(sheetStatus.length&&!sheetStatus.includes(sh.status))return false;
  if(sheetPeriod.from&&day<sheetPeriod.from||sheetPeriod.to&&(!day||day>sheetPeriod.to))return false;
  return !q||sh.sheetNo.toLowerCase().includes(q)||(sh.sheetDate??"").includes(q)||sheetDateLabel(sh).includes(q)});
 const recountCells=detail?.locationCounts.filter(cell=>!detail.lines.find(l=>l.lineKey===cell.sourceLineKey)?.locked)??[];
 const filledCount=currentSheet?.status==="RECOUNTING"
  ?recountCells.filter(cell=>cell.recountQty!==null).length:currentSheet?.counted??0;
 const totalCount=currentSheet?.status==="RECOUNTING"?recountCells.length:currentSheet?.total??0;
 const loadManual=useCallback(async(sheetNo:string)=>{
  const rows=await call<ManualRow[]>("/"+encodeURIComponent(sheetNo)+"/manual-locations");
  setManualRows(rows);
 },[]);
 const open=async(sheetNo:string,bodyPath:string,body?:Record<string,unknown>,method="POST")=>{
   setBusy(true);
   try{
     const data=await call<{id?:string}>(("/"+encodeURIComponent(sheetNo)+"/"+bodyPath),method,body);
     if(data.id)job.attach(data.id);
     await Promise.all([loadSheets(),loadDetail(sheetNo)]);
     setMessage("操作已送出或儲存。");
   }catch(e){reportError(errorOf(e))}
   finally{setBusy(false)}
 };
 const update=async()=>{
   setBusy(true);
   try{
    const data=await call<{id:string}>("/sync","POST");
    job.attach(data.id);
   }catch(e){reportError(errorOf(e))}
   finally{setBusy(false)}
 };
 const changeDraft=(key:string,value:string)=>setDrafts(prev=>({...prev,[key]:value}));
 async function saveCell(cell:StocktakeLocationCount,force=false){
  if(!detail||busy)return;
  const key=String(cell.id),value=draftRef.current[key];
  if(inFlightSave.current.has(key)||value===undefined)return;
  if(conflict?.key===key&&!force)return;
  if(value!==""&&!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,4})?$/.test(value)){
   reportError("數量格式錯誤：不可為負數，最多 4 位小數且小於十億。");return;
  }
  inFlightSave.current.add(key);setSaving(key);
  try{
   const fresh=await call<{sheet:StocktakeSheet;locationCount:StocktakeLocationCount}>(
    "/"+encodeURIComponent(detail.sheet.sheetNo)+"/line","PATCH",
    {locationCountId:cell.id,quantity:value===""?null:value,expectedVersion:cell.version});
   setDetail(old=>old&&old.sheet.sheetNo===fresh.sheet.sheetNo?{
    ...old,sheet:fresh.sheet.version===old.sheet.version+1?fresh.sheet:old.sheet,
    locationCounts:old.locationCounts.map(c=>c.id===cell.id&&fresh.locationCount.version>=c.version?fresh.locationCount:c)
   }:old);
   setDrafts(old=>{const next={...old};if(next[key]===value)delete next[key];return next});
   setConflict(null);
  }catch(e){
   if(e instanceof ApiClientError&&e.code==="STOCKTAKE_VERSION_CONFLICT"){
    setConflict({key,quantity:value});
    await loadDetail(detail.sheet.sheetNo);
    reportError("這個儲位剛被其他人修改，請比較數量。");
   }else reportError(errorOf(e));
  }finally{inFlightSave.current.delete(key);setSaving(null)}
 }
 function useLatest(cell:StocktakeLocationCount){
  const key=String(cell.id);
  setConflict(null);setDrafts(prev=>{const next={...prev};delete next[key];return next});
 }
 async function afterConfirm(action:"first-confirm"|"second-confirm"|"retry-write"|"refresh"){
   if(!currentSheet)return;
   const lines=detail?.lines??[],cells=detail?.locationCounts??[];
   const unfilled=action==="first-confirm"?cells.filter(c=>c.firstQty===null).length:
     action==="second-confirm"?cells.filter(c=>!lines.find(l=>l.lineKey===c.sourceLineKey)?.locked&&c.recountQty===null).length:0;
   const resolved=stocktakeAggregateLines(lines,cells);
   const writeRows=action==="second-confirm"?stocktakeWriteRows(resolved).length:0;
   const explain=action==="first-confirm"
     ? `儲位批號格：${cells.length}；未填：${unfilled}；需複盤品號：確認後依 ERP 帳面核算並顯示。`
     :action==="second-confirm"
       ? `儲位批號格：${cells.length}；未複盤：${unfilled}；將寫回 ${writeRows} 列（含新增批號）。`
       :action==="retry-write"?"將用相同實盤數量再次要求 ERP 寫回與核對。":"請確認要執行此操作。";
   if(unfilled){reportError("還有 "+unfilled+" 列未填，不能確認。");return}
   if(!await confirm({title:action==="first-confirm"?"第一次主管確認":action==="second-confirm"?"第二次主管確認":"確認操作",
     description:explain,confirmLabel:"確認執行"}))return;
   await open(currentSheet.sheetNo,action,{expectedVersion:currentSheet.version});
 }
 async function addIgnored(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!ignoreForm)return;
  setBusy(true);
  try{await call("/ignore","POST",{sheetNo:ignoreForm.trim()});setIgnoreForm("");await loadSheets()}
  catch(err){reportError(errorOf(err))}finally{setBusy(false)}
 }
 async function removeIgnored(sh:{sheetNo:string}){
  if(!await confirm({title:"移除忽略底稿",description:"確認從忽略清單移除 "+sh.sheetNo+"？",confirmLabel:"移除"}))return;
  setBusy(true);
  try{
   await call("/ignore","DELETE",{sheetNo:sh.sheetNo});
   await loadSheets();
  }catch(e){reportError(errorOf(e))}finally{setBusy(false)}
 }
 async function addBatch(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!currentSheet||!batchForm)return;
  const {quantity,...identifiers}=batchForm;
  setBusy(true);
  try{
   await call("/"+encodeURIComponent(currentSheet.sheetNo)+"/batches","POST",
    {...identifiers,...(quantity.trim()?{quantity:quantity.trim()}:{})});
   setBatchForm(null);
   await Promise.all([loadSheets(),loadDetail(currentSheet.sheetNo)]);
  }catch(e){reportError(errorOf(e))}
  finally{setBusy(false)}
 }
 async function deleteBatch(line:StocktakeLine){
  if(!currentSheet||!detail)return;
  const cells=detail.locationCounts.filter(c=>c.sourceLineKey===line.lineKey);
  if((cells.length>1||cells.some(c=>c.firstQty!==null||c.recountQty!==null))&&
   !await confirm({title:"刪除新增批號",
    description:"此批號目前連結 "+cells.length+" 個儲位，刪除會一次移除這個批號在所有儲位的盤點數量，並保留修改紀錄。確定刪除？",
    confirmLabel:"確認刪除",confirmTone:"danger"}))return;
  await open(currentSheet.sheetNo,"batches",{lineKey:line.lineKey,expectedVersion:line.version,expectedSheetVersion:currentSheet.version,confirmNonEmpty:true},"DELETE");
 }
 async function showHistory(line:StocktakeLine,cell:StocktakeLocationCount){
  if(!currentSheet)return;
  try{
   const rows=await call<LineHistory[]>("/"+encodeURIComponent(currentSheet.sheetNo)+
    "/history?lineKey="+encodeURIComponent(line.lineKey)+"&locationCountId="+cell.id);
   setHistory({line,cell,rows});
  }catch(e){reportError(errorOf(e))}
 }
 async function renameLocation(itemCode:string,warehouseName:string,fromLocation:string,toLocation:string){
  if(!currentSheet)return false;
  setBusy(true);
  try{
   await call("/"+encodeURIComponent(currentSheet.sheetNo)+"/locations","PATCH",{
    itemCode,warehouseName,fromLocation,toLocation,expectedVersion:currentSheet.version
   });
   await loadDetail(currentSheet.sheetNo);return true;
  }catch(e){reportError(errorOf(e));return false}finally{setBusy(false)}
 }
 async function verifyManual(row:ManualRow,checked:boolean){
  if(!currentSheet||!detail)return;
  const cell=detail.locationCounts.find(c=>c.id===row.locationCountId);
  if(!cell)return;
  if(checked&&!await confirm({title:"確認已在 ERP 手動修改儲位",
   description:"確認已人工核對 ERP 中品號 "+row.itemCode+"、批號 "+row.batch+" 的儲位？本操作不會修改 ERP。",
   confirmLabel:"標記已人工完成"}))return;
  setBusy(true);
  try{
   await call("/"+encodeURIComponent(currentSheet.sheetNo)+"/manual-locations","PATCH",
    {locationCountId:row.locationCountId,expectedVersion:cell.version,verified:checked});
   await Promise.all([loadDetail(currentSheet.sheetNo),loadManual(currentSheet.sheetNo)]);
  }catch(e){reportError(errorOf(e))}finally{setBusy(false)}
 }
 const ignoredActions=(sh:typeof ignored[number])=><RowActions><IconButton variant="table" icon={Icons.remove} tone="danger" label={"移除 "+sh.sheetNo} disabled={busy}
        onClick={()=>void removeIgnored(sh)}/></RowActions>;
 const manualActions=(row:typeof manualRows[number])=><RowActions><IconButton variant="table" icon={row.verifiedAt?Icons.back:Icons.check} label={row.verifiedAt?"撤銷完成":"標記完成"} disabled={busy}
       onClick={()=>void verifyManual(row,!row.verifiedAt)}/></RowActions>;
 return <section className="cy-store-stocktake">
  {job.result&&(job.result.status==="QUEUED"||job.result.status==="RUNNING")?<div className="cy-op-panel"><ErpJobStatus result={job.result}/></div>:null}
  <div className="cy-md cy-stocktake-md" data-pane={pane.pane}>
   <nav className="cy-op-panel cy-md-list cy-stocktake-sheets" aria-label="盤點單清單">
    <ListTools create={{label:"同步ERP",disabled:busy||job.busy,onClick:()=>void update()}}
     search={{value:sheetSearch,onChange:setSheetSearch,label:"搜尋盤點單清單",placeholder:"單號、日期"}} count={shownSheets.length}>
     <FilterMenu value={sheetStatus} onChange={setSheetStatus} period={{value:sheetPeriod,onChange:setSheetPeriod}}
      sections={[statusSection(SHEET_STATUSES.map(code=>({code,label:LIST_STATUS_LABELS[code]??STOCKTAKE_LABELS[code],tone:STOCKTAKE_STATUS_TONE[code]})),sheetCounts)]}/>
     <button type="button" className="cy-op-button" onClick={()=>setRecordsOpen(true)}>盤點紀錄</button>
    </ListTools>
    {sheets===null?<Loading/>:null}
    <div className="cy-op-list cy-stocktake-list">
     {shownSheets.map(s=><ResultRow key={s.sheetNo} lead={s.sheetDate?formatDate(s.sheetDate):"尚無日期"} name={s.sheetNo}
       status={<StatusChip tone={STOCKTAKE_STATUS_TONE[s.status]}>{LIST_STATUS_LABELS[s.status]??STOCKTAKE_LABELS[s.status]}</StatusChip>} tight={s.status in LIST_STATUS_LABELS}
       selected={s.sheetNo===selected} onClick={()=>{setSelected(s.sheetNo);if(compact)pane.open()}}/>)}
     {sheets?.length===0?<p className="cy-op-empty">尚無盤點單。請按「同步ERP」取得底稿。</p>:null}
     {sheets&&sheets.length>0&&!shownSheets.length?<p className="cy-op-empty">沒有符合條件的盤點單。</p>:null}
    </div>
   </nav>
   <section className="cy-op-panel cy-md-detail cy-stocktake-main">
    {compact?<MasterDetailBack label="返回盤點單清單" onBack={pane.close}/>:null}
    {!currentSheet?<MasterDetailEmpty title="請選擇盤點單" loading={selected!==null&&failedSheet!==selected}/>:<>
     <header className="cy-record-header">
      <div className="cy-ordering-title">
       <h2>{currentSheet.sheetNo}</h2>
       <StatusChip tone={STOCKTAKE_STATUS_TONE[currentSheet.status]}>{STOCKTAKE_LABELS[currentSheet.status]}</StatusChip>
       <span className="cy-ordering-title-meta">{currentSheet.sheetDate?formatDate(currentSheet.sheetDate)+"盤點":"尚無日期"}<span className="cy-stocktake-sheet-progress"> · 商品 {filledCount}/{totalCount} 已填</span></span>
      </div>
      <RecordActions view={<>
       {manager&&currentSheet.status==="COUNTING"&&currentSheet.detailReadAt?
        <button className="cy-op-button" disabled={busy} type="button" onClick={()=>void afterConfirm("refresh")}>重新整理</button>:null}
       {manager?<button className="cy-op-button" type="button" onClick={()=>{setManualOpen(true);void loadManual(currentSheet.sheetNo).catch(e=>reportError(errorOf(e)))}}>ERP 儲位待手動修改</button>:null}</>}>
       {manager&&currentSheet.status==="COUNTING"&&currentSheet.detailReadAt?
        <button className="cy-op-button primary" disabled={busy} type="button" onClick={()=>void afterConfirm("first-confirm")}>初盤確認</button>:null}
       {manager&&currentSheet.status==="RECOUNTING"?
        <button className="cy-op-button primary" disabled={busy} type="button" onClick={()=>void afterConfirm("second-confirm")}>複盤確認</button>:null}
       {manager&&currentSheet.status==="WRITE_FAILED"?
        <button className="cy-op-button primary" disabled={busy} type="button" onClick={()=>void afterConfirm("retry-write")}>重新寫回</button>:null}
      </RecordActions>
     </header>
     {currentSheet.status==="WRITE_FAILED"?<section className="cy-stocktake-write-failure" role="alert">
       <h4>ERP 寫回未完成，盤點尚未確認</h4>
       {(()=>{const failed=writeFailure(currentSheet.writeResult);
         const errors=failed?.results?.filter(x=>!x.ok)??[];
         const mismatches=failed?.mismatches??[];
         return <>
          {failed?.error?<p>{failed.error}</p>:null}
          {errors.length?<><strong>寫入失敗（{errors.length} 列）</strong>
            <ul>{errors.map(x=><li key={x.key}>列鍵 {x.key}：{x.message||"ERP 寫入未完成"}</li>)}</ul></>:null}
          {mismatches.length?<><strong>ERP 核對差異（{mismatches.length} 列）</strong>
            <ul>{mismatches.map(x=><li key={x.key}>列鍵 {x.key}／{x.itemCode}
              {x.batch?"／批號 "+x.batch:""}：應為 {x.expected}，ERP 為 {x.actual}</li>)}</ul></>:null}
          {!failed?.error&&!errors.length&&!mismatches.length?
            <p>ERP 尚未確認本張盤點單。請主管先核對實際 ERP 狀態，再決定是否重新寫回。</p>:null}
         </>})()}
       <small>重新寫回不會自動執行，必須由管理員再次確認。</small>
      </section>:null}
     <DataViewToolbar searchValue={search} onSearchChange={setSearch}
      searchLabel="搜尋儲位、品號、品名、批號" searchPlaceholder="搜尋儲位、品號、品名、批號"
      filters={<select className="cy-op-input" aria-label="顯示篩選" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}>
       <option value="ALL">全部</option><option value="UNFILLED">未填</option>
       <option value="DIFFERENCE">有差異</option><option value="ADDED">新增批號</option>
      </select>}/>
     <section className="cy-ordering-lines cy-stocktake-detail-section" aria-label="盤點品號庫存明細">
      <h3>盤點品號庫存明細</h3>
      <StocktakeGroupedDetail detail={detail!} search={search} filter={filter}
       drafts={drafts} saving={saving} conflictKey={conflict?.key??null}
       onDraft={changeDraft} onSave={(cell,force)=>void saveCell(cell,force)}
       onConflictUseLatest={useLatest} onHistory={(line,cell)=>void showHistory(line,cell)}
       onDeleteBatch={line=>void deleteBatch(line)}
       onAddBatch={(itemCode,warehouseName,locationCode)=>setBatchForm({itemCode,warehouseName,locationCode,batch:"",quantity:""})}
       onRename={renameLocation}/>
     </section>
    </>}
   </section>
  </div>
  {ignoreForm!==null?<Dialog size="medium" open title="忽略底稿管理" className="cy-stocktake-ignore-dialog" onClose={()=>setIgnoreForm(null)}>
   <form className="cy-stocktake-ignore-form" onKeyDown={enterAdvancesThenSubmits} onSubmit={e=>void addIgnored(e)}>
    <FormSection><div className="cy-stocktake-ignore-input">
     <Field label="底稿編號" size="l" required>
      <input className="cy-op-input" pattern="[A-Za-z0-9]{1,20}" maxLength={20}
       value={ignoreForm} onChange={e=>setIgnoreForm(e.target.value)}/>
     </Field>
     <button className="cy-op-button primary" type="submit" disabled={busy}>新增</button>
    </div></FormSection>
   </form>
   <section className="cy-stocktake-ignored-list" aria-label="已忽略底稿">
    <h3>已忽略底稿（{ignored.length}）</h3>
    {ignored.length?<div className="cy-op-table-wrap">
     {compact?<CompactTable label="忽略底稿" columns={[{key:"no",label:"底稿編號"},{key:"at",label:"加入時間",width:130},{key:"ops",label:"操作",width:44,align:"center"}]}
      rows={ignored.map(sh=>({key:sh.sheetNo,label:sh.sheetNo,cells:{no:sh.sheetNo,at:date(sh.createdAt),ops:ignoredActions(sh)}}))}/>:<table className="cy-op-table cy-stocktake-ignored-table">
      <colgroup><col/><col style={{width:"12em"}}/><col style={{width:rowActionsWidth(1)}}/></colgroup>
      <thead><tr><th scope="col">底稿編號</th><th scope="col">加入時間</th><th scope="col">操作</th></tr></thead>
      <tbody>{ignored.map(sh=><tr key={sh.sheetNo}>
       <td data-label="底稿編號" data-priority="title"><strong>{sh.sheetNo}</strong></td>
       <td data-label="加入時間" className="cy-nowrap">{date(sh.createdAt)}</td>
       <td data-label="操作">{ignoredActions(sh)}</td>
      </tr>)}</tbody>
     </table>}
    </div>:<p className="cy-op-empty">目前沒有忽略底稿。</p>}
   </section>
  </Dialog>:null}
  {batchForm?<Dialog size="medium" showCloseButton={false} open title="新增批號" onClose={()=>setBatchForm(null)}
   footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={()=>setBatchForm(null)}>取消</button>
    <button type="submit" form="cy-stocktake-batch-form" className="cy-op-button primary" disabled={busy}>新增</button></div>}>
   <form id="cy-stocktake-batch-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void addBatch(e)}>
    <FormSection>
     <Field label="品號" size="m"><input className="cy-op-input" value={batchForm.itemCode} readOnly/></Field>
      <Field label="庫別" size="m"><input className="cy-op-input" value={batchForm.warehouseName} readOnly/></Field>
      <Field label="WEB 儲位" size="m"><input className="cy-op-input" value={batchForm.locationCode||"未指定儲位"} readOnly/></Field>
     <Field label="新批號" required size="m"><input className="cy-op-input" maxLength={80} value={batchForm.batch}
       onChange={e=>setBatchForm(s=>s?{...s,batch:e.target.value}:null)}/></Field>
     <Field label={currentSheet?.status==="RECOUNTING"?"複盤數量":"初盤數量"} size="s"><input className="cy-op-input" inputMode="decimal" value={batchForm.quantity}
       onChange={e=>setBatchForm(s=>s?{...s,quantity:e.target.value}:null)}/></Field>
    </FormSection>
   </form>
  </Dialog>:null}
  {manualOpen?<Dialog size="large" open title="ERP 儲位待手動修改" onClose={()=>setManualOpen(false)}>
   <p>此清單只用來核對人工 ERP 作業，本頁不會呼叫 QUERY 修改儲位。須在 ERP 完成作業後再標記完成。</p>
   {manualRows.length?<div className="cy-op-table-wrap">
    {compact?<CompactTable label="ERP 儲位待手動修改" columns={[{key:"item",label:"品號／批號"},{key:"erp",label:"ERP 儲位",width:84},{key:"web",label:"WEB 儲位",width:84}]}
     rows={manualRows.map(row=>({key:row.locationCountId,label:row.itemCode,cells:{item:row.itemCode+"／"+(row.batch||"無"),erp:row.erpLocationCode||"未指定",web:row.locationCode||"未指定"},
      actions:<><span className="cy-ct-step">{row.warehouseName}</span><StatusChip tone={row.verifiedAt?"success":"warning"}>{row.verifiedAt?"已人工完成":"待手動修改"}</StatusChip>{manualActions(row)}</>}))}/>:<table className="cy-op-table cy-stocktake-manual-table">
     <colgroup><col/><col style={{width:"17%"}}/><col style={{width:"17%"}}/><col style={{width:"17%"}}/><col style={{width:"9em"}}/><col style={{width:rowActionsWidth(1)}}/></colgroup>
     <thead><tr><th>品號／批號</th><th>庫別</th><th>ERP 儲位</th><th>WEB 儲位</th><th className="cy-stocktake-table-center">狀態</th><th className="cy-stocktake-table-center">操作</th></tr></thead>
     <tbody>{manualRows.map(row=><tr key={row.locationCountId}>
      <td data-label="品號／批號" data-priority="title">{row.itemCode}／{row.batch||"無"}</td><td data-label="庫別">{row.warehouseName}</td>
      <td data-label="ERP 儲位">{row.erpLocationCode||"未指定"}</td><td data-label="WEB 儲位">{row.locationCode||"未指定"}</td>
      <td data-label="狀態" className="cy-stocktake-table-center"><StatusChip tone={row.verifiedAt?"success":"warning"}>{row.verifiedAt?"已人工完成":"待手動修改"}</StatusChip></td>
      <td data-label="操作">{manualActions(row)}</td>
     </tr>)}</tbody>
    </table>}
   </div>:<p className="cy-op-empty">目前沒有需要人工修改的 ERP 儲位。</p>}
  </Dialog>:null}
  {history?<Dialog size="medium" open title={history.line.itemCode+"／"+(history.cell.locationCode||"未指定儲位")+"／"+history.line.batch+" 修改紀錄"} dismissible={false} showCloseButton={false} onClose={()=>setHistory(null)}
    footer={<button type="button" className="cy-op-button" onClick={()=>setHistory(null)}>關閉</button>}>
    {history.rows.length? <ul>{history.rows.map(h=><li key={h.id}>{date(h.at)} {h.actorName}：{h.field} {h.beforeValue??"未填"} → {h.afterValue??"空"}</li>)}</ul>:
     <p>尚無修改紀錄。</p>}
   </Dialog>:null}
  {recordsOpen?<StocktakeRecordsDialog onIgnore={manager?()=>setIgnoreForm(""):undefined} onClose={()=>setRecordsOpen(false)}/>:null}
  {confirmationDialog}
 </section>;
}
