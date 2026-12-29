import {useEffect,useRef,useState,type KeyboardEvent,type ChangeEvent,type FocusEvent,type ReactNode} from "react";
import type {OrderingSourceKind,OrderingSection} from "../../shared/ordering";
import {parseQuantity,lineState,LINE_STATE_LABELS,CLOSED_AS_LABELS,type OrderingClosedAs} from "../../shared/ordering";
import {IconButton} from "./actions/IconButton";
import {Icons} from "./actions/icons";
import {RowActions,RowActionSlot,RowTextButton,rowActionsWidth} from "./actions/RowActions";
import {useCompactLayout} from "./foundation/useCompactLayout";
import {ListRow} from "./mobile/ListRow";
import {BottomSheet} from "./overlays/Dialog";
import {RecordSheet,type SheetCell,type SheetRow} from "./forms/RecordSheet";
import {CellSuggest,type CellOption,type ItemSuggestion} from "./CellSuggest";
export interface GridLine{ id:number;section:OrderingSection;sortOrder:number;itemCode:string;itemName:string;vendorItemCode:string;vendorItemName:string;spec:string;publisher?:string;author?:string;quantityText:string;unit:string;note:string;vendorNameFollows?:boolean;quantity?:number|null;received?:number;closedAs?:OrderingClosedAs|null;closedNote?:string; }
const columns={
 GENERAL:[["itemCode","品號"],["itemName","品名"],["vendorItemCode","廠商品號"],["vendorItemName","廠商品名"],["quantityText","數量"],["unit","單位"],["note","備註"]],
 VENDOR:[["itemCode","品號"],["itemName","品名"],["vendorItemCode","廠商品號"],["vendorItemName","廠商品名"],["quantityText","數量"],["unit","單位"],["note","備註"]],
 CN_REGULAR:[["itemCode","品號"],["itemName","品名"],["quantityText","數量"],["unit","單位"],["note","備註"]],
 CN_CUSTOM:[["itemCode","品號"],["itemName","品名"],["spec","規格"],["quantityText","數量"],["unit","單位"],["note","備註"]],
} as const;
/** 自訂中國貨 書籍 (user 2026-11-11): 規格 is split in 出版社 and 作者. */
const CN_BOOK_COLUMNS=[["itemCode","品號"],["itemName","品名"],["publisher","出版社"],["author","作者"],["quantityText","數量"],["unit","單位"],["note","備註"]] as const;
const receiptState=(row:GridLine)=>lineState({quantity:row.quantity===undefined?parseQuantity(row.quantityText).quantity:row.quantity,received:row.received??0,closedAs:row.closedAs??null});
// Presentation only: a closed remainder must not hide goods already received.
const closedWithReceipt=(row:GridLine)=>!!row.closedAs&&(row.received??0)>0;
const receiptLabel=(row:GridLine)=>row.closedAs?(closedWithReceipt(row)?"部分到貨結案":"未到貨結案"):receiptState(row)==="OPEN"?"待到貨":receiptState(row)==="RECEIVED"?"已到齊":LINE_STATE_LABELS[receiptState(row)];
const displayQuantity=(value:number)=>value.toLocaleString("zh-TW",{useGrouping:false,maximumFractionDigits:12});
/** What a final save of an unchanged row sends: its own vendor values, so they are remembered. */
const finalPatch=(row:GridLine):Partial<GridLine>=>({...(row.vendorItemCode?{vendorItemCode:row.vendorItemCode}:{}),...(row.vendorNameFollows===false&&row.vendorItemName?{vendorItemName:row.vendorItemName}:{})});
const empty=(section:OrderingSection,id:number):GridLine=>({id,section,sortOrder:0,itemCode:"",itemName:"",vendorItemCode:"",vendorItemName:"",spec:"",quantityText:"",unit:"",note:""});
export type OrderingGridState={dirty:boolean;saving:boolean;failed:boolean};
export type OrderingGridEditor={flush:()=>Promise<boolean>;discard:()=>void;openNew?:()=>void};
type Props={kind:OrderingSourceKind;section:OrderingSection;lines:GridLine[];busy:boolean;readOnly?:boolean;onCommit:(line:GridLine,patch:Partial<GridLine>,final:boolean)=>Promise<GridLine>;onDelete:(line:GridLine)=>Promise<void>;
 /** Asked before a delete starts (the page's confirm dialog); the row shows its pending state only after a yes. */
 confirmDelete?:(line:GridLine)=>Promise<boolean>;onRegister?:(editor:OrderingGridEditor|null)=>void;onStateChange?:(state:OrderingGridState)=>void;onReorder?:(lineIds:number[])=>Promise<unknown>;
 /** Sent order view: settle the rest of a line that is still waiting (指定結案). Same action as the 未到貨 list. */
 onCloseLine?:(line:GridLine)=>void;
 /** Revising after a partial receipt (user 2026-11-09): only 廠商品號／廠商品名 stay editable; no add, delete or reorder. */
 vendorOnly?:boolean;
 /** A reason to frame a row in red (e.g. the same item is still waiting to arrive), shown on hover. */
 warnRow?:(row:GridLine)=>string|undefined;
 /** 自訂中國貨: the 照片 cell of a saved line (user 2026-11-11). */
 photoCell?:(row:GridLine)=>ReactNode;
 /** 打品名時的商品候選；沒有給就只能自己打。點進品號、品名格會先用空白呼叫一次，讓清單先載入。 */
 suggestItems?:(text:string)=>readonly ItemSuggestion[];
 /** 這個品號能選的單位（基本單位＋單位換算）；點進單位格才問。 */
 unitOptions?:(itemCode:string)=>Promise<readonly CellOption[]>};
const SORTABLE_BASE=["itemCode","itemName","vendorItemCode","vendorItemName"];
const collator=new Intl.Collator("zh-Hant",{numeric:true,sensitivity:"base"});
export function OrderingGrid({kind,section,lines,busy,readOnly=false,onCommit,onDelete,confirmDelete,onRegister,onStateChange,onReorder,onCloseLine,vendorOnly=false,warnRow,photoCell,suggestItems,unitOptions}:Props){
 const compact=useCompactLayout();
 const [mobileRowId,setMobileRowId]=useState<number|null>(null);
 // View-only sort by a header click (ascending, descending, off); with it off, 項次 drags reorder the saved rows.
 const [sort,setSort]=useState<{field:string;dir:1|-1}|null>(null);
 const dragging=useRef<number|null>(null);
 const [dropTarget,setDropTarget]=useState<number|null>(null);
 const nextTemp=useRef(-2);
 const containerRef=useRef<HTMLDivElement>(null);
 const [drafts,setDrafts]=useState<GridLine[]>(()=>[empty(section,-1)]);
 const draftsRef=useRef(drafts);
 const inFlight=useRef(new Map<number,Promise<boolean>>());
 const savedDrafts=useRef(new Map<number,{line:GridLine;input:GridLine}>());
 const savedRowKeys=useRef(new Map<number,number>());
 const cellSaves=useRef(new Map<string,{value:string;final:boolean;promise:Promise<boolean>}>());
 // Autosave while typing is not final (the server neither fills nor remembers vendor values from it).
 // A blur, Enter or flush makes it final: new rows still saving pick it up, saved rows send it once more.
 const wantFinal=useRef(new Set<number>());
 // Saved rows whose last save was only an autosave, with the fields it carried; the final save resends
 // exactly those, so a cleared field stays cleared and only a 品號 entered just now pulls in ERP values.
 const unfinal=useRef(new Map<number,Set<string>>());
 const markUnfinal=(id:number,field?:string)=>{const set=unfinal.current.get(id)??new Set<string>();if(field)set.add(field);unfinal.current.set(id,set)};
 const markFinal=(id:number,field:string)=>{const set=unfinal.current.get(id);if(!set)return;set.delete(field);if(!set.size)unfinal.current.delete(id)};
 const actionSaves=useRef(new Set<Promise<boolean>>());
 // The value last sent for each saved cell ("id|field"). A final resend after an autosave sends this, not
 // the row from props: props can still be the copy from before that autosave came back (user 2026-11-11:
 // 規格 typed while the previous save was pending was overwritten by the old value).
 const lastSent=useRef(new Map<string,string>());
 const skipBlur=useRef(new Set<string>());
 const saveTimers=useRef(new Map<string,ReturnType<typeof setTimeout>>());
 const cancelTimer=(key:string)=>{const timer=saveTimers.current.get(key);if(timer!==undefined)clearTimeout(timer);saveTimers.current.delete(key)};
 const cancelAllTimers=()=>{for(const timer of saveTimers.current.values())clearTimeout(timer);saveTimers.current.clear()};
 const [editing,setEditing]=useState<Record<string,string>>({});
 const editingRef=useRef(editing);
 const [saveError,setSaveError]=useState(false);
 // 品號 lookups in flight (the server fills 品名 etc. while the row saves): row id -> latest token. Only the latest
 // lookup of a row shows or clears the 「查詢中」 state, so an older answer arriving late never ends a newer one.
 const [lookups,setLookups]=useState<Record<number,number>>({});
 const lookupToken=useRef(0),lookupLatest=useRef(new Map<number,number>());
 const dropLookup=(id:number)=>setLookups(prev=>{if(!(id in prev))return prev;const next={...prev};delete next[id];return next});
 const beginLookup=(id:number)=>{const token=++lookupToken.current;lookupLatest.current.set(id,token);setLookups(prev=>({...prev,[id]:token}));return token};
 const endLookup=(id:number,token:number)=>{if(lookupLatest.current.get(id)!==token)return;lookupLatest.current.delete(id);dropLookup(id)};
 const cancelLookup=(id:number)=>{lookupLatest.current.delete(id);dropLookup(id)};
 // Rows whose delete was confirmed and is waiting for the server: they stay in place, dimmed, until the answer comes.
 const [suggest,setSuggest]=useState<{row:number;field:string;anchor:HTMLElement;options:readonly CellOption[];active:number}|null>(null);
 const unitFocus=useRef<object|null>(null);
 const [deleting,setDeleting]=useState<Record<number,true>>({});
 const clearDeleting=(id:number)=>setDeleting(prev=>{if(!(id in prev))return prev;const next={...prev};delete next[id];return next});
 const setEdits=(update:(previous:Record<string,string>)=>Record<string,string>)=>{editingRef.current=update(editingRef.current);setEditing(editingRef.current)};
 useEffect(()=>{cancelAllTimers();draftsRef.current=[empty(section,-1)];setDrafts(draftsRef.current);nextTemp.current=-2;inFlight.current.clear();savedDrafts.current.clear();savedRowKeys.current.clear();cellSaves.current.clear();wantFinal.current.clear();unfinal.current.clear();editingRef.current={};setEditing({});setSaveError(false)},[section,kind]);
 // 自訂中國貨 (user 2026-11-11): 商品 keeps 規格; 書籍 has 出版社 and 作者 (sortable) instead.
 const book=kind==="CN_CUSTOM"&&section==="OTHER";
 const fields:readonly (readonly [keyof GridLine,string])[]=book?CN_BOOK_COLUMNS:columns[kind];
 const SORTABLE=new Set<string>(book?[...SORTABLE_BASE,"publisher"]:SORTABLE_BASE);
 const lockedFields=(row:GridLine):ReadonlySet<string>|null=>readOnly||!vendorOnly||row.id<=0?null:new Set(fields.map(([f])=>f as string).filter(f=>f!=="vendorItemCode"&&f!=="vendorItemName"));
 const lockedTitle=(_row:GridLine)=>"部分到貨後只能修改廠商品號、廠商品名";
 const closable=(row:GridLine)=>readOnly&&!!onCloseLine&&row.id>0&&["OPEN","PARTIAL"].includes(receiptState(row));
 // Under 備註 (user 2026-11-09): 其他 shows only its reason; 缺貨／取消 show the option, plus a reason if one was given.
 const closedText=(row:GridLine)=>!row.closedAs?"":row.closedAs==="OTHER"&&row.closedNote?row.closedNote:CLOSED_AS_LABELS[row.closedAs]+(row.closedNote?"－"+row.closedNote:"");
 const closedSummary=(row:GridLine)=>{
  if(!row.closedAs)return undefined;
  const quantity=row.quantity===undefined?parseQuantity(row.quantityText).quantity:row.quantity;
  const unit=row.unit?" "+row.unit:"";
  return "已到 "+displayQuantity(row.received??0)+"／"+(quantity===null?row.quantityText:displayQuantity(quantity))+unit+
   (quantity===null?"":"；剩餘 "+displayQuantity(Math.max(0,quantity-(row.received??0)))+unit+"指定結案")+"；原因："+closedText(row);
 };
 const mappedIds=new Set([...savedDrafts.current.values()].map(x=>x.line.id));
 // Drag ordering is optimistic (user 2026-11-03): the dropped order shows at once and stays while it
 // saves in the background; new lines from the server (or a failed save) replace it.
 const [localOrder,setLocalOrder]=useState<number[]|null>(null);
 useEffect(()=>{setLocalOrder(null)},[lines]);
 const sectionLines=(()=>{const rows=lines.filter(x=>x.section===section);if(!localOrder)return rows;const at=new Map(localOrder.map((id,i)=>[id,i]));return rows.slice().sort((a,b)=>(at.get(a.id)??1e9)-(at.get(b.id)??1e9))})();
 // 出版社 sorts by 出版社, then 作者 within each 出版社 (user 2026-11-11), then 品名; 作者 is not sorted on its own.
 const sortKeys=(field:string)=>field==="publisher"?["publisher","author","itemName"]:[field];
 const sorted=(rows:GridLine[])=>sort?rows.slice().sort((a,b)=>{for(const k of sortKeys(sort.field)){const c=collator.compare(String(a[k as keyof GridLine]??""),String(b[k as keyof GridLine]??""));if(c)return sort.dir*c}return a.sortOrder-b.sortOrder}):rows;
 const visible=readOnly?sorted(sectionLines):[...sorted(sectionLines.filter(x=>!mappedIds.has(x.id))),...(vendorOnly?[]:drafts)];
 const mobileKey=(row:GridLine)=>savedRowKeys.current.get(row.id)??row.id;
 const mobileRow=visible.find(row=>mobileKey(row)===mobileRowId);
 const canDrag=!readOnly&&!vendorOnly&&!sort&&!!onReorder&&!busy;
 // Editable blocks (user 2026-11-11): a header click puts the rows in that order once and saves it, like a drag;
 // rows typed afterwards stay where they are. Clicking the same header again reverses. Read-only views only sort the view.
 const [applied,setApplied]=useState<{field:string;dir:1|-1}|null>(null);
 const persistSort=!readOnly&&!vendorOnly&&!!onReorder;
 const toggleSort=(field:string)=>{
  if(!persistSort){setSort(prev=>prev?.field!==field?{field,dir:1}:prev.dir===1?{field,dir:-1}:null);return}
  const dir:1|-1=applied?.field===field&&applied.dir===1?-1:1;
  const order={field,dir};
  const ids=sectionLines.filter(x=>x.id>0).slice().sort((a,b)=>{for(const k of sortKeys(field)){const c=collator.compare(String(a[k as keyof GridLine]??""),String(b[k as keyof GridLine]??""));if(c)return dir*c}return a.sortOrder-b.sortOrder}).map(x=>x.id);
  setApplied(order);
  if(!ids.length||ids.every((id,i)=>id===sectionLines[i]?.id))return;
  setLocalOrder(ids);
  runAction(()=>onReorder!(ids).catch(error=>{setLocalOrder(null);throw error}));
 };
 const shownSort=persistSort?applied:sort;
 const drop=(targetId:number)=>{
  const from=dragging.current;dragging.current=null;setDropTarget(null);
  if(from===null||from===targetId||!onReorder)return;
  const ids=sectionLines.map(x=>x.id),a=ids.indexOf(from),b=ids.indexOf(targetId);if(a<0||b<0)return;
  ids.splice(a,1);ids.splice(b,0,from);
  setLocalOrder(ids);
  runAction(()=>onReorder(ids).catch(error=>{setLocalOrder(null);throw error}));
 };
 // A saved 廠商品名 that still follows 品名 edits as empty (品名 shows as its placeholder), so typing
 // your own never starts by deleting a copy; leaving it empty keeps following 品名.
 const follows=(row:GridLine)=>row.id>0&&row.vendorNameFollows===true;
 const getValue=(row:GridLine,field:string)=>field==="vendorItemName"&&follows(row)?"":String(row[field as keyof GridLine]??"");
 const hasInput=(row:GridLine)=>fields.some(([field])=>getValue(row,field).trim());
 const canSave=(row:GridLine)=>hasInput(row); // partial drafts persist; /send owns completeness validation.
 const hasSavedEdits=(values:Record<string,string>)=>Object.keys(values).some(key=>Number(key.split("|")[0])>0);
 const dirty=!readOnly&&(drafts.some(hasInput)||hasSavedEdits(editing));
 const saving=!readOnly&&(inFlight.current.size>0||cellSaves.current.size>0||actionSaves.current.size>0);
 useEffect(()=>{onStateChange?.({dirty,saving,failed:!readOnly&&saveError})},[dirty,saving,saveError,readOnly,onStateChange]);
 // A draft row is swapped for its saved row once its save completes. Keystrokes that land in that moment still
 // arrive on the draft's handlers (user 2026-11-09: typed text vanished when tabbing fast), so they are routed
 // to the saved row instead of the draft that no longer exists.
 const promoted=useRef(new Map<number,GridLine>());
 const linesRef=useRef(lines);linesRef.current=lines;
 const liveRow=(row:GridLine):GridLine=>{
  if(row.id>=0||draftsRef.current.some(d=>d.id===row.id))return row;
  const saved=promoted.current.get(row.id);
  return saved?linesRef.current.find(l=>l.id===saved.id)??saved:row;
 };
 const setDraftValue=(row:GridLine,field:string,value:string)=>{
  draftsRef.current=draftsRef.current.map(d=>d.id===row.id?{...d,[field]:value}:d);
  setDrafts(draftsRef.current);
 };
 const focus=(id:number,field:string)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
  const target=id<0?[...savedRowKeys.current].find(([,key])=>key===id)?.[0]??id:id;
  containerRef.current?.querySelector<HTMLInputElement|HTMLTextAreaElement>(`[data-order-row="${target}"][data-order-field="${field}"]`)?.focus();
 }));
 const commitNew=(row:GridLine,final=true)=>{
  if(readOnly)return Promise.resolve(false);
  if(final)wantFinal.current.add(row.id);
  const latest=draftsRef.current.find(d=>d.id===row.id);
  const pending=inFlight.current.get(row.id);if(pending)return pending;
  if(!latest||!canSave(latest))return Promise.resolve(false);
  setSaveError(false);
  // The next editable row exists immediately even with a slow API; never disable its inputs.
  if(draftsRef.current.at(-1)?.id===row.id){
   const another=empty(section,nextTemp.current--);
   draftsRef.current=[...draftsRef.current,another];setDrafts(draftsRef.current);
  }
  const save=async()=>{
   // Follow only newly typed edits; failed requests are never replayed automatically.
   let sentFinal=false;
   for(let pass=0;pass<8;pass++){
    const current=draftsRef.current.find(d=>d.id===row.id);if(!current)return true;
    const known=savedDrafts.current.get(row.id),snapshot={...current};
    const patch:Partial<GridLine>=known?Object.fromEntries(fields.filter(([field])=>getValue(snapshot,field)!==getValue(known.input,field)).map(([field])=>[field,getValue(snapshot,field)])):{...snapshot,id:0};
    const final=wantFinal.current.has(row.id);
    if(!known||Object.keys(patch).length||(final&&!sentFinal)){
     const sent=known&&!Object.keys(patch).length?{...finalPatch(known.line),...(known.line.itemCode?{itemCode:known.line.itemCode}:{})}:patch;
     const lookup="itemCode" in sent&&String(sent.itemCode??"").trim()?beginLookup(row.id):0;
     if(!lookup&&"itemCode" in sent)cancelLookup(row.id);
     let persisted:GridLine;
     try{persisted=await onCommit(known?.line??{...snapshot,id:0},sent,final)}finally{if(lookup)endLookup(row.id,lookup)}
     if(!persisted||persisted.id<=0)throw new Error("未取得儲存確認，請保留輸入後重試");
     sentFinal=final;
     savedDrafts.current.set(row.id,{line:persisted,input:snapshot});
     savedRowKeys.current.set(persisted.id,row.id);
    }
    const newest=draftsRef.current.find(d=>d.id===row.id);
    if(newest&&fields.some(([field])=>getValue(newest,field)!==getValue(snapshot,field)))continue;
    if(wantFinal.current.has(row.id)&&!sentFinal)continue;
    const saved=savedDrafts.current.get(row.id)?.line;
    if(saved){if(sentFinal)unfinal.current.delete(saved.id);else markUnfinal(saved.id,saved.itemCode?"itemCode":undefined)}
    wantFinal.current.delete(row.id);
    if(saved)promoted.current.set(row.id,saved);
    draftsRef.current=draftsRef.current.filter(d=>d.id!==row.id);savedDrafts.current.delete(row.id);
    setDrafts(draftsRef.current);
    setEdits(prev=>Object.fromEntries(Object.entries(prev).filter(([key])=>!key.startsWith(row.id+"|"))));
    return true;
   }
   // Continuous editing is left dirty for the next explicit blur/Enter/flush.
   return false;
  };
  const promise=save().catch(()=>{setSaveError(true);return false}).finally(()=>{inFlight.current.delete(row.id);setDrafts([...draftsRef.current])});
  inFlight.current.set(row.id,promise);setDrafts([...draftsRef.current]);return promise;
 };
 // 廠商品號／品名 the member typed on a saved row in this session. When its 品號 or 品名 changes later, the
 // server drops vendor values that came from the old item's memory; it cannot tell a typed value from a
 // remembered one, so a save of 品號／品名 carries the typed ones along (user 2026-11-03: they vanished).
 // The typed value itself is kept: the row from props may not show it yet while its save is queued.
 const typedVendor=useRef(new Map<number,Map<"vendorItemCode"|"vendorItemName",string>>());
 const withTypedVendor=(row:GridLine,patch:Partial<GridLine>):Partial<GridLine>=>{
  const typed=typedVendor.current.get(row.id);
  if(!typed?.size||!("itemCode" in patch||"itemName" in patch))return patch;
  return {...Object.fromEntries(typed),...patch};
 };
 const commitCell=(row:GridLine,field:keyof GridLine,value:string,final=true):Promise<boolean>=>{
  cancelTimer(row.id+"|"+field);
  if(readOnly)return Promise.resolve(false);
  if(final&&field==="quantityText"){
   // 數量打「3箱」就是 3 箱：拆成數量與單位，原本帶出的單位換掉（使用者 2026-12-30）。
   const typed=parseQuantity(value);
   if(typed.unit&&(row.id<0||value!==getValue(row,field)||unfinal.current.get(row.id)?.has(field)))return commitFields(row,{quantityText:typed.text,unit:typed.unit});
  }
  if(row.id<0){setDraftValue(row,field,value);return commitNew(row,final)}
  const key=row.id+"|"+field,queued=cellSaves.current.get(key);
  if(queued?.value===value){
   if(!final||queued.final)return queued.promise;
   return queued.promise.then(()=>commitFinal(row));
  }
  if(!queued&&getValue(row,field)===value){
   setEdits(prev=>{const n={...prev};delete n[key];return n});
   return final&&unfinal.current.has(row.id)?commitFinal(row):Promise.resolve(true);
  }
  setSaveError(false);
  if(final)markFinal(row.id,field);else markUnfinal(row.id,field);
  if(field==="vendorItemCode"||field==="vendorItemName"){const typed=typedVendor.current.get(row.id)??new Map();if(value.trim())typed.set(field,value);else typed.delete(field);typedVendor.current.set(row.id,typed)}
  lastSent.current.set(key,value);
  const lookup=field==="itemCode"?(value.trim()?beginLookup(row.id):(cancelLookup(row.id),0)):0;
  const promise=onCommit(row,withTypedVendor(row,{[field]:value}),final).then(()=>{setEdits(prev=>{
    if(prev[key]!==value)return prev;
    const n={...prev};delete n[key];return n;
   });return true}).catch(()=>{setSaveError(true);return false}).finally(()=>{
    if(lookup)endLookup(row.id,lookup);
    if(cellSaves.current.get(key)?.promise===promise)cellSaves.current.delete(key);setDrafts([...draftsRef.current]);
   });
  cellSaves.current.set(key,{value,final,promise});setDrafts([...draftsRef.current]);return promise;
 };
 /** 一次改同一列的好幾格（選商品：品號＋品名；數量打「3箱」：數量＋單位），只存一次。 */
 const commitFields=(row:GridLine,patch:Partial<Record<"itemCode"|"itemName"|"quantityText"|"unit",string>>):Promise<boolean>=>{
  if(readOnly)return Promise.resolve(false);
  const entries=Object.entries(patch) as [string,string][];
  for(const [field] of entries)cancelTimer(row.id+"|"+field);
  if(row.id<0){
   setEdits(prev=>({...prev,...Object.fromEntries(entries.map(([field,value])=>[row.id+"|"+field,value]))}));
   for(const [field,value] of entries)setDraftValue(row,field,value);
   return commitNew(row);
  }
  setEdits(prev=>({...prev,...Object.fromEntries(entries.map(([field,value])=>[row.id+"|"+field,value]))}));
  setSaveError(false);
  for(const [field,value] of entries){markFinal(row.id,field);lastSent.current.set(row.id+"|"+field,value)}
  const lookup=patch.itemCode?beginLookup(row.id):0;
  const promise=onCommit(row,withTypedVendor(row,patch),true).then(()=>{setEdits(prev=>{
    const n={...prev};for(const [field,value] of entries)if(n[row.id+"|"+field]===value)delete n[row.id+"|"+field];return n;
   });return true}).catch(()=>{setSaveError(true);return false}).finally(()=>{
    if(lookup)endLookup(row.id,lookup);
    for(const [field] of entries)if(cellSaves.current.get(row.id+"|"+field)?.promise===promise)cellSaves.current.delete(row.id+"|"+field);
    setDrafts([...draftsRef.current]);
   });
  for(const [field,value] of entries)cellSaves.current.set(row.id+"|"+field,{value,final:true,promise});
  setDrafts([...draftsRef.current]);return promise;
 };
 const focusAfter=(row:GridLine,field:string)=>{const next=fields[fields.findIndex(([f])=>f===field)+1];if(next)focus(row.id,next[0])};
 /** 選了候選：商品的品號、品名一次存，單位、廠商品號由伺服器依品號帶入；單位只存這一格。 */
 const pickOption=(row:GridLine,field:string,option:CellOption)=>{
  setSuggest(null);
  void commitFields(row,field==="unit"?{unit:option.value}:{itemCode:option.value,itemName:option.text});
  focusAfter(row,field);
 };
 /** 點進單位格：商品有兩種以上單位才跳選單。 */
 const openUnits=(row:GridLine,anchor:HTMLElement)=>{
  const token=unitFocus.current={},code=(editingRef.current[row.id+"|itemCode"]??row.itemCode).trim();
  if(!code||!unitOptions)return;
  void unitOptions(code).then(options=>{
   if(unitFocus.current===token&&options.length>1)setSuggest({row:mobileKey(row),field:"unit",anchor,options,active:-1});
  }).catch(()=>undefined);
 };
 /** Re-sends a saved row's own vendor values as final, after it was only autosaved. */
 const commitFinal=(row:GridLine)=>{
  const fieldsToResend=unfinal.current.get(row.id);
  if(!fieldsToResend)return Promise.resolve(true);
  unfinal.current.delete(row.id);
  const latest=linesRef.current.find(l=>l.id===row.id)??row;
  const valueOf=(field:string)=>lastSent.current.get(row.id+"|"+field)??getValue(latest,field);
  const patch=withTypedVendor(latest,{...finalPatch(latest),...Object.fromEntries([...fieldsToResend].map(field=>[field,valueOf(field)]))});
  const promise=onCommit(latest,patch,true).then(()=>true).catch(()=>{unfinal.current.set(row.id,fieldsToResend);setSaveError(true);return false})
   .finally(()=>{actionSaves.current.delete(promise);setDrafts([...draftsRef.current])});
  actionSaves.current.add(promise);return promise;
 };
 const editor=useRef<OrderingGridEditor>({flush:async()=>true,discard:()=>{}});
 editor.current.discard=()=>{cancelAllTimers();draftsRef.current=[empty(section,nextTemp.current--)];savedDrafts.current.clear();setDrafts(draftsRef.current);setEdits(()=>({}));setSaveError(false);setMobileRowId(null)};
 editor.current.openNew=()=>{
  if(readOnly)return;
  let row=draftsRef.current.find(d=>!hasInput(d));
  if(!row){row=empty(section,nextTemp.current--);draftsRef.current=[...draftsRef.current,row];setDrafts(draftsRef.current)}
  setMobileRowId(row.id);
 };
 editor.current.flush=async()=>{
  cancelAllTimers();
  if(readOnly)return true;
  const work=draftsRef.current.filter(hasInput).map(row=>commitNew(row));
  for(const row of lines.filter(x=>x.section===section)){
   const pending=fields.filter(([field])=>editingRef.current[row.id+"|"+field]!==undefined);
   for(const [field] of pending)work.push(commitCell(row,field,editingRef.current[row.id+"|"+field]));
   if(!pending.length&&unfinal.current.has(row.id))work.push(commitFinal(row));
  }
  work.push(...inFlight.current.values(),...[...cellSaves.current.values()].map(x=>x.promise),...actionSaves.current);
  const okay=(await Promise.all(work)).every(Boolean);
  return okay&&!draftsRef.current.some(hasInput)&&!hasSavedEdits(editingRef.current);
 };
 useEffect(()=>{onRegister?.(readOnly?null:editor.current);return()=>onRegister?.(null)},[onRegister,readOnly]);
 function enter(e:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>,row:GridLine,col:number){
  if(e.key!=="Enter"||e.nativeEvent.isComposing)return;
  e.preventDefault();
  const field=fields[col][0];
  const target=e.currentTarget;
  if(row.id>0)skipBlur.current.add(row.id+"|"+field);
  commitCell(row,field,target.value);
  const locked=lockedFields(row),nextCol=fields.findIndex(([f],c)=>c>col&&!locked?.has(f));
  if(nextCol>=0)focus(row.id,fields[nextCol][0]);
  else{
   const currentRows=[...lines.filter(x=>x.section===section),...draftsRef.current];
   const index=currentRows.findIndex(r=>r.id===row.id);
   let next=currentRows[index+1];
   if(!next&&row.id<0){
    next=empty(section,nextTemp.current--);
    draftsRef.current=[...draftsRef.current,next];setDrafts(draftsRef.current);
   }
   if(next){const lockedNext=lockedFields(next);focus(next.id,(fields.find(([f])=>!lockedNext?.has(f))??fields[0])[0])}
  }
 }
 const scheduleSave=(row:GridLine,field:string,value:string)=>{
  const key=row.id+"|"+field;cancelTimer(key);
  saveTimers.current.set(key,setTimeout(()=>{
   saveTimers.current.delete(key);
   if(row.id<0){void commitNew(row,false)}
   else{void commitCell(row,field as keyof GridLine,editingRef.current[key]??value,false)}
  },900));
 };
 useEffect(()=>()=>cancelAllTimers(),[]);
 const runAction=(job:()=>Promise<unknown>)=>{
  setSaveError(false);
  const promise=job().then(()=>true).catch(()=>{setSaveError(true);return false}).finally(()=>{actionSaves.current.delete(promise);setDrafts([...draftsRef.current])});
  actionSaves.current.add(promise);setDrafts([...draftsRef.current]);
 };

 useEffect(()=>{setDeleting(prev=>{const ids=Object.keys(prev).filter(id=>lines.some(l=>l.id===Number(id)));return ids.length===Object.keys(prev).length?prev:Object.fromEntries(ids.map(id=>[id,true as const]))})},[lines]);
 const removeRow=async(row:GridLine)=>{
  if(deleting[row.id])return;
  if(confirmDelete&&!await confirmDelete(row))return;
  setDeleting(prev=>({...prev,[row.id]:true}));
  runAction(()=>onDelete(row).then(()=>clearDeleting(row.id),error=>{clearDeleting(row.id);throw error}));
 };
 // 品名 cell state next to a 品號: 查詢中 while its lookup runs; 查無此品號 when a saved code came back without a 品名.
 const lookupState=(row:GridLine,field:string):"pending"|"missing"|undefined=>{
  if(field!=="itemName"||readOnly)return undefined;
  if(lookups[row.id])return "pending";
  return kind!=="CN_CUSTOM"&&row.id>0&&row.itemCode.trim()&&!row.itemName.trim()&&editing[row.id+"|itemName"]===undefined?"missing":undefined;
 };
 const renderEditor=(row:GridLine,field:keyof GridLine,title:string,col:number,index:number)=>{
  const key=row.id+"|"+field,value=editing[key]??getValue(row,field);
  // 自訂中國貨 (user 2026-11-11): 規格、出版社、作者 also wrap when longer than their column.
  const multiline=field==="itemName"||field==="vendorItemName"||field==="note"||(kind==="CN_CUSTOM"&&(field==="spec"||field==="publisher"||field==="author"));
  const props={
   "data-order-row":row.id,"data-order-field":field,
   className:(compact?"cy-sheet-input":"cy-ordering-cell")+(multiline?" cy-ordering-multiline":""),
   "aria-label":title+" 第"+(index+1)+"列",title,value,disabled:busy||!!deleting[row.id],
   placeholder:field==="vendorItemName"&&row.itemName?row.itemName:lookupState(row,field)==="missing"?"查無此品號":undefined,
   "aria-busy":inFlight.current.has(row.id)||(lookups[row.id]&&field==="itemName")||undefined,
   required:field==="quantityText"||(field==="itemName"&&kind!=="GENERAL"&&kind!=="VENDOR"),
   onChange:(e:ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
    const live=liveRow(row),liveKey=live.id+"|"+field,value=e.target.value;
    setEdits(prev=>({...prev,[liveKey]:value}));
    if(live.id<0)setDraftValue(live,field,value);
    scheduleSave(live,field,value);
    if(field==="itemName"&&suggestItems){const items=suggestItems(value);setSuggest(items.length?{row:mobileKey(live),field,anchor:e.currentTarget,options:items.map(item=>({value:item.itemNo,code:item.itemNo,text:item.name})),active:-1}:null)}
   },
   onFocus:(e:FocusEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
    if(field==="itemCode"||field==="itemName")suggestItems?.("");
    if(field==="unit")openUnits(liveRow(row),e.currentTarget);
   },
   onBlur:(e:FocusEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
    const live=liveRow(row),id=live.id+"|"+field;
    if(field==="itemName"||field==="unit"){unitFocus.current=null;setSuggest(null)}
    if(skipBlur.current.delete(id)||skipBlur.current.delete(row.id+"|"+field)){cancelTimer(id);return}
    void commitCell(live,field,e.currentTarget.value);
   },
   onKeyDown:(e:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
    if(suggest?.field===field&&suggest.row===mobileKey(row)&&!e.nativeEvent.isComposing){
     const count=suggest.options.length;
     if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();setSuggest({...suggest,active:e.key==="ArrowDown"?Math.min(count-1,suggest.active+1):Math.max(-1,suggest.active-1)});return}
     if(e.key==="Escape"){e.preventDefault();e.stopPropagation();setSuggest(null);return}
     if(e.key==="Enter"){const chosen=suggest.options[suggest.active];if(chosen){e.preventDefault();pickOption(liveRow(row),field,chosen);return}setSuggest(null)}
    }
    enter(e,liveRow(row),col);
   },
  };
  return multiline?<textarea {...props} rows={1} ref={element=>{if(element){element.style.height="34px";element.style.height=Math.min(176,Math.max(34,element.scrollHeight))+"px"}}}/>:<input {...props}/>;
 };
 const suggestList=(row:GridLine,field:string)=>suggest?.field===field&&suggest.row===mobileKey(row)?<CellSuggest key={field} label={field==="unit"?"單位":"商品候選"} minWidth={field==="unit"?110:320} anchor={suggest.anchor} options={suggest.options} active={suggest.active} onPick={option=>pickOption(liveRow(row),field,option)} onClose={()=>setSuggest(null)}/>:null;
 /** 手機的品項視窗用共用資料單（左欄名、右內容），查看與編輯同一種樣子（使用者 2026-12-30）。 */
 const sheetRows=(row:GridLine):SheetRow[]=>{
  const index=visible.findIndex(x=>mobileKey(x)===mobileRowId),locked=lockedFields(row);
  const cells:SheetCell[]=fields.map(([field,title],col)=>({label:title,
   required:!readOnly&&(field==="quantityText"||(field==="itemName"&&kind!=="GENERAL"&&kind!=="VENDOR")),
   view:readOnly&&field==="quantityText"&&closedWithReceipt(row)?<span className="cy-ordering-original-quantity">{row.quantityText}</span>:String(row[field]??""),
   edit:readOnly||locked?.has(field)?undefined:renderEditor(row,field,title,col,index)}));
  if(readOnly)cells.push({label:"已到數量",view:<span className={closedWithReceipt(row)?"cy-ordering-received":undefined}>{row.received??0}</span>});
  if(photoCell&&row.id>0)cells.push({label:"照片",view:photoCell(row)});
  if(readOnly)cells.push({label:"狀態",view:<>{receiptLabel(row)}{row.closedAs?<><br/>{closedSummary(row)}</>:null}</>});
  return cells.map(cell=>({columns:"1fr",cells:[cell]}));
 };
 const closeMobileSheet=()=>{
  if(readOnly){setMobileRowId(null);return}
  void editor.current.flush().then(ok=>{if(ok)setMobileRowId(null)});
 };
 return <div ref={containerRef} className="cy-ordering-grid-scroll" role="region" aria-label="叫貨明細" tabIndex={0}>
 {compact?<div className="cy-mobile-editable-list" aria-label="叫貨品項">
  {visible.filter(row=>row.id>0||hasInput(row)).map((row,i)=><ListRow key={mobileKey(row)}
   title={(i+1)+". "+(row.itemName||row.vendorItemName||"未命名品項")}
   subtitle={row.itemCode||"未填品號"}
   trailing={<span className="cy-ordering-receipt-summary"><span><span className={readOnly&&closedWithReceipt(row)?"cy-ordering-original-quantity":undefined}>{row.quantityText?row.quantityText+(row.unit?" "+row.unit:""):"未填數量"}</span>{readOnly?<small className={closedWithReceipt(row)?"cy-ordering-received":undefined}> · 已到 {row.received??0}</small>:null}</span>{readOnly?<small>{receiptLabel(row)}</small>:null}</span>}
   label={"編輯第"+(i+1)+"項 "+(row.itemName||row.itemCode||"未命名品項")}
   selected={mobileKey(row)===mobileRowId} onClick={()=>setMobileRowId(mobileKey(row))}/>)}
  {!readOnly&&!visible.some(row=>row.id>0||hasInput(row))?<p className="cy-op-empty">尚無品項，請按「新增品項」。</p>:null}
  {mobileRow?<BottomSheet open title={(readOnly?"查看":"編輯")+"品項："+(mobileRow.itemName||mobileRow.itemCode||"新項目")} onClose={closeMobileSheet} showCloseButton={false}
   footer={<div className="cy-dialog-action-row">
    {mobileRow.id>0&&!readOnly&&!lockedFields(mobileRow)?<button type="button" className="cy-op-button danger" disabled={busy} onClick={()=>{void removeRow(mobileRow);setMobileRowId(null)}}>刪除品項</button>:null}
    {closable(mobileRow)?<button type="button" className="cy-op-button" disabled={busy} onClick={()=>{setMobileRowId(null);onCloseLine!(mobileRow)}}>指定結案</button>:null}
    <button type="button" className="cy-op-button primary" disabled={busy} onClick={closeMobileSheet}>{readOnly?"關閉":"儲存並關閉"}</button>
   </div>}>
   <RecordSheet label="叫貨品項" editing={!readOnly} labels="left" rows={sheetRows(mobileRow)}/>
   {fields.map(([field])=>suggestList(mobileRow,field))}
   {!readOnly&&lockedFields(mobileRow)?<p>{lockedTitle(mobileRow)}</p>:null}
  </BottomSheet>:null}
 </div>:<table className="cy-ordering-grid" data-kind={kind} data-readonly={readOnly||undefined} data-photo={photoCell?true:undefined}>
   <colgroup><col className="cy-ordering-col-index"/>{fields.flatMap(([field])=>[<col key={field} className={"cy-ordering-col-"+field}/>,...(readOnly&&field==="quantityText"?[<col key="received" className="cy-ordering-col-received"/>]:[])])}{photoCell?<col className="cy-ordering-col-photo"/>:null}{readOnly?<col className="cy-ordering-col-status"/>:<col style={{width:rowActionsWidth(1)}}/>}{readOnly&&onCloseLine?<col style={{width:rowActionsWidth(0,1)}}/>:null}</colgroup>
   <thead><tr><th scope="col">項次</th>{fields.flatMap(([field,label])=>[<th scope="col" key={field} className={field==="quantityText"?"is-number":undefined} aria-sort={shownSort?.field===field?(shownSort.dir===1?"ascending":"descending"):undefined}>{SORTABLE.has(field)?<button type="button" className="cy-ordering-sort" data-active={shownSort?.field===field||undefined} title={persistSort?"依"+label+"重新排列並儲存順序（再按一次反向）":"依"+label+"排序（再按一次反向，第三次取消）"} onClick={()=>toggleSort(field)}>{label}<svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true"><path d="M5 1 8.5 5h-7z" data-on={shownSort?.field===field&&shownSort.dir===1||undefined}/><path d="M5 13 1.5 9h7z" data-on={shownSort?.field===field&&shownSort.dir===-1||undefined}/></svg></button>:label}</th>,...(readOnly&&field==="quantityText"?[<th scope="col" key="received" className="is-number">已到數量</th>]:[])])}{photoCell?<th scope="col" className="is-center">照片</th>:null}{readOnly?<th scope="col" className="is-center">狀態</th>:<th scope="col" className="is-center">操作</th>}{readOnly&&onCloseLine?<th scope="col" className="is-center">操作</th>:null}</tr></thead>
   <tbody>{visible.map((row,i)=>{const warning=warnRow?.(row);return <tr key={savedRowKeys.current.get(row.id)??row.id} className={readOnly&&row.closedAs&&!closedWithReceipt(row)?"cy-row-struck":undefined} data-saving={inFlight.current.has(row.id)||undefined} data-deleting={deleting[row.id]||undefined} data-warning={warning?true:undefined} data-drop-target={dropTarget===row.id||undefined}
    onDragOver={e=>{if(dragging.current!==null&&row.id>0){e.preventDefault();if(dropTarget!==row.id)setDropTarget(row.id)}}} onDrop={e=>{e.preventDefault();drop(row.id)}}>
    <td data-label="項次" data-col="index" draggable={canDrag&&row.id>0||undefined} className={canDrag&&row.id>0?"cy-ordering-drag":undefined} title={canDrag&&row.id>0?"拖曳調整順序":undefined}
     onDragStart={e=>{dragging.current=row.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(row.id))}} onDragEnd={()=>{dragging.current=null;setDropTarget(null)}}>{warning?<span className="cy-ordering-dup-mark" data-tooltip={warning} tabIndex={0} aria-label={warning}>{Icons.warning}</span>:null}{i+1}</td>
    {fields.flatMap(([field,title],col)=>{

     const locked=readOnly||!!lockedFields(row)?.has(field);
     const lookup=lookupState(row,field);
     return [<td key={field} data-label={title} data-col={field} data-lookup={lookup} data-locked={!readOnly&&locked||undefined} title={!readOnly&&locked?lockedTitle(row):undefined}>{locked&&field==="note"&&row.closedAs&&!row.note?null:locked?<span className={"cy-ordering-cell-text"+(field==="quantityText"?" cy-ordering-quantity"+(readOnly&&closedWithReceipt(row)?" cy-ordering-original-quantity":""):"")+((field==="itemName"||field==="vendorItemName"||field==="note"||(kind==="CN_CUSTOM"&&(field==="spec"||field==="publisher"||field==="author")))?" cy-ordering-wrap":"")}>{String(row[field as keyof GridLine]??"")}</span> :<>{renderEditor(row,field,title,col,i)}{suggestList(row,field)}</>}
      {field==="note"&&row.closedAs?<small className="cy-ordering-closed-note">{closedText(row)}</small>:null}
      {lookup==="pending"?<span className="cy-ordering-lookup" role="status"><span className="cy-loading-spinner" aria-hidden="true"/>查詢中…</span>:null}</td>,...(readOnly&&field==="quantityText"?[<td key="received" data-label="已到數量" data-col="received"><span className={"cy-ordering-cell-text cy-ordering-quantity"+(closedWithReceipt(row)?" cy-ordering-received":"")}>{row.received??0}</span></td>]:[])];
    })}
    {photoCell?<td className="cy-ordering-photo-cell" data-label="照片" data-col="photo">{row.id>0?photoCell(row):null}</td>:null}
    {readOnly?<td className="cy-ordering-status-cell" data-label="狀態" data-col="status"><span className={"cy-ordering-status-chip state-"+receiptState(row).toLowerCase()} title={closedSummary(row)}>{receiptLabel(row)}</span></td>:null}
    {readOnly&&onCloseLine?<td className="cy-ordering-close-cell" data-label="操作" data-col="close"><RowActions>{closable(row)?<RowTextButton text="指定結案" disabled={busy} onClick={()=>onCloseLine(row)}/>:<RowActionSlot text/>}</RowActions></td>:null}
    {!readOnly?<td className="cy-ordering-grid-actions" data-label="操作" data-col="actions"><RowActions>{row.id>0&&!lockedFields(row)?deleting[row.id]?<span className="cy-ordering-delete-pending" role="status" aria-label={"刪除第"+(i+1)+"列中"}><span className="cy-loading-spinner" aria-hidden="true"/></span>:<IconButton variant="table" icon={Icons.remove} tone="danger" label={"刪除第"+(i+1)+"列"} disabled={busy||actionSaves.current.size>0} onClick={()=>void removeRow(row)}/>:<RowActionSlot/>}</RowActions></td>:null}</tr>})}</tbody>
  </table>}
  {visible.filter(x=>x.quantityText&&parseQuantity(x.quantityText).quantity===null).map(x=><p key={x.id} className="cy-notice cy-notice-warning">「{x.itemName||x.vendorItemName||x.itemCode}」數量無法拆解，保留文字、不計到貨量。</p>)}
 </div>;
}
