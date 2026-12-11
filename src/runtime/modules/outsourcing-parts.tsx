import {useEffect,useRef,useState,type ReactElement,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {EntryTable,EntryHeading} from "../../ui/forms/EntryTable";
import {Field} from "../../ui/forms/Field";
import {DataViewToolbar} from "../../ui/data/DataViewToolbar";
import {OpenOnlyToggle} from "../../ui/data/OpenOnlyToggle";
import {EntityPicker} from "../../ui/pickers/EntityPicker";
import {formatItem} from "../../ui/foundation/format";
import type {OutsourcingItemOption} from "../../../shared/business-lookups";
import {loadOutsourcingLookups} from "../api/outsourcing-runtime-client";

/** Search by 品號／品名／規格 for every item picker in this module. */
export const searchItems=async(query:string)=>(await loadOutsourcingLookups({itemQuery:query,limit:30})).items;
export const itemLabel=(row:{itemNo:string;name:string})=>formatItem(row.itemNo,row.name);
/** 單價：千分位，最多四位小數（不補零）。 */
export const priceText=(value:string)=>{const n=Number(value);return Number.isFinite(n)?new Intl.NumberFormat("zh-TW",{maximumFractionDigits:4}).format(n):value;};

/** Dialog / sheet grid whose cells are the inputs (no separate form rows). */
export function Grid({label,headers,required=[],children}:{label:string;headers:readonly string[];required?:readonly string[];children:ReactNode}){
 return <EntryTable label={label}><thead><tr>{headers.map(h=><th key={h} scope="col"><EntryHeading required={required.includes(h)}>{h}</EntryHeading></th>)}</tr></thead><tbody><tr>{children}</tr></tbody></EntryTable>;
}
export function Cell({label,children}:{label:string;children:ReactElement}){
 return <td><Field label={label} presentation="cell">{children}</Field></td>;
}
export function ItemSelect({value,onChange,disabled=false,label="商品"}:{value:OutsourcingItemOption|null;onChange:(v:OutsourcingItemOption|null)=>void;disabled?:boolean;label?:string}){
 return <EntityPicker label={<span className="cy-visually-hidden">{label}</span>} value={value} onSelect={onChange} search={searchItems}
  getKey={r=>r.id} getLabel={itemLabel} disabled={disabled} minQueryLength={0}/>;
}

/**
 * List toolbar shared by 代工單／協力廠商／BOM: 新增 + 搜尋 on the first line, the filter (a select or the shared
 * 顯示使用中 toggle) below, and the count. Phones move the same controls into the shared DataViewToolbar.
 */
export function ListToolbar({compact,search,onSearch,searchLabel,placeholder,createLabel,onCreate,busy,filter,openOnly,count}:{
 compact:boolean;search:string;onSearch:(v:string)=>void;searchLabel:string;placeholder:string;createLabel:string;onCreate:()=>void;busy:boolean;
 filter?:ReactNode;openOnly?:{value:boolean;onChange:(v:boolean)=>void;label:string};count:number;
}){
 const create=<button type="button" className="cy-op-button primary" disabled={busy} onClick={onCreate}>{createLabel}</button>;
 const toggle=openOnly?<OpenOnlyToggle value={openOnly.value} onChange={openOnly.onChange} openLabel={openOnly.label}/>:null;
 if(compact)return <DataViewToolbar searchValue={search} onSearchChange={onSearch} searchLabel={searchLabel} searchPlaceholder={placeholder}
  filters={filter} activeFilterCount={0} actions={<>{toggle}{create}</>} resultSummary={"共 "+count+" 筆"}/>;
 return <div className="cy-md-toolbar">
  <div className="cy-md-toolbar-lead">{create}
   <input className="cy-op-input" type="search" aria-label={searchLabel} placeholder={placeholder} value={search} onChange={e=>onSearch(e.target.value)}/></div>
  {toggle||filter?<div className="cy-md-toolbar-row cy-out-filter-row">{toggle}{filter}</div>:null}
  <div className="cy-md-count">共 {count} 筆</div>
 </div>;
}

/** A floating list under a table cell (position:fixed so the scrolling table never clips it). */
function FloatingList({anchor,onClose,children,minWidth=280}:{anchor:HTMLElement|null;onClose:()=>void;children:ReactNode;minWidth?:number}){
 useEffect(()=>{
  const down=(event:PointerEvent)=>{const target=event.target as HTMLElement;if(target.closest("[data-out-floating]")||target.closest("[data-out-floating-trigger]"))return;onClose();};
  const key=(event:KeyboardEvent)=>{if(event.key==="Escape")onClose();};
  document.addEventListener("pointerdown",down);document.addEventListener("keydown",key);
  return()=>{document.removeEventListener("pointerdown",down);document.removeEventListener("keydown",key);};
 },[onClose]);
 if(!anchor)return null;
 const box=(anchor.closest("td")??anchor).getBoundingClientRect();
 return createPortal(<div className="cy-out-floating" data-out-floating role="listbox"
  style={{position:"fixed",zIndex:500,top:box.bottom+2,left:Math.min(box.left,Math.max(8,window.innerWidth-Math.max(box.width,minWidth)-8)),minWidth:Math.max(box.width,minWidth)}}>{children}</div>,document.body);
}

export interface ItemEntry {itemNo:string;nameText:string;item:OutsourcingItemOption|null}
export const blankEntry=():ItemEntry=>({itemNo:"",nameText:"",item:null});
export const entryOf=(item:OutsourcingItemOption|null):ItemEntry=>item?{itemNo:item.itemNo,nameText:item.name,item}:blankEntry();

/** 品號: leaving the field fills 品名 and 單位 from the item master; an unknown 品號 shows 「品號錯誤」. */
export function ItemNoCell({entry,onResolved,label="品號"}:{entry:ItemEntry;onResolved:(next:ItemEntry)=>void;label?:string}){
 const [text,setText]=useState(entry.itemNo);
 useEffect(()=>setText(entry.itemNo),[entry.itemNo]);
 async function resolve(){
  const code=text.trim();
  if(!code){onResolved(blankEntry());return;}
  if(entry.item&&entry.item.itemNo===code)return;
  try{
   const found=(await loadOutsourcingLookups({itemQuery:code,limit:10})).items.find(r=>r.itemNo.toLowerCase()===code.toLowerCase())??null;
   onResolved(found?entryOf(found):{itemNo:code,nameText:"品號錯誤",item:null});
  }catch{onResolved({itemNo:code,nameText:"品號錯誤",item:null});}
 }
 return <input className="cy-sheet-input" aria-label={label} value={text} onChange={e=>setText(e.target.value)} onBlur={()=>void resolve()}/>;
}

/** 品名: typing searches after 500 ms; the 搜尋 button searches now. Picking a result fills 品號、品名 and 單位. */
export function ItemNameCell({entry,onTyped,onPick,label="品名"}:{entry:ItemEntry;onTyped:(text:string)=>void;onPick:(item:OutsourcingItemOption)=>void;label?:string}){
 const [results,setResults]=useState<readonly OutsourcingItemOption[]|null>(null);
 const [failed,setFailed]=useState(false);
 const typed=useRef(false),timer=useRef<number|undefined>(undefined),wrap=useRef<HTMLDivElement>(null);
 const run=async(query:string)=>{
  if(!query.trim()||query==="品號錯誤"){setResults(null);return;}
  try{setFailed(false);setResults(await searchItems(query.trim()));}catch{setFailed(true);setResults([]);}
 };
 useEffect(()=>()=>window.clearTimeout(timer.current),[]);
 return <div className="cy-out-itemname" ref={wrap}>
  <input className={"cy-sheet-input"+(entry.nameText==="品號錯誤"?" cy-out-invalid":"")} aria-label={label} value={entry.nameText}
   onChange={e=>{typed.current=true;onTyped(e.target.value);window.clearTimeout(timer.current);const text=e.target.value;timer.current=window.setTimeout(()=>void run(text),500);}}/>
  <button type="button" className="cy-out-search-btn" data-out-floating-trigger aria-label={"搜尋"+label} title={"搜尋"+label} onClick={()=>void run(entry.nameText)}>搜尋</button>
  {results?<FloatingList anchor={wrap.current} onClose={()=>setResults(null)}>
   {failed?<div className="cy-out-floating-message">搜尋失敗，請稍後再試</div>:null}
   {!failed&&results.length===0?<div className="cy-out-floating-message">找不到符合的商品</div>:null}
   {results.map(r=><button type="button" role="option" aria-selected={false} key={r.id} className="cy-out-floating-option"
    onMouseDown={e=>e.preventDefault()} onClick={()=>{setResults(null);onPick(r);}}><strong>{r.itemNo}</strong> {r.name}{r.spec?" "+r.spec:""}</button>)}
  </FloatingList>:null}
 </div>;
}

/** 單位: the unit with a ▼ that lists 箱（100 盒） style choices; a single unit shows no ▼. */
export function UnitDropdownCell({item,unit,onChange,label="單位"}:{item:OutsourcingItemOption|null;unit:string;onChange:(unit:string)=>void;label?:string}){
 const [open,setOpen]=useState(false);
 const wrap=useRef<HTMLDivElement>(null);
 const units=item?.allowedUnits??[];
 return <div className="cy-out-unitcell" ref={wrap}>
  <input className="cy-sheet-input" aria-label={label} readOnly value={unit}/>
  {units.length>1?<button type="button" className="cy-out-unit-btn" data-out-floating-trigger aria-label={"選擇"+label} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>▼</button>:null}
  {open?<FloatingList anchor={wrap.current} onClose={()=>setOpen(false)} minWidth={120}>
   {units.map(u=><button type="button" role="option" aria-selected={u===unit} key={u} className="cy-out-floating-option"
    onClick={()=>{setOpen(false);onChange(u);}}>{item?.unitLabels?.[u]??u}</button>)}
  </FloatingList>:null}
 </div>;
}
