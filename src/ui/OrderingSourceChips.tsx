import {SearchInput} from "./forms/SearchInput";
import {useMemo,useState} from "react";
import type {OrderingSource} from "../../shared/ordering";
import "./ordering-source-chips.css";

/** Vendor chips shown without a search (user 2026-12-21). */
export const VENDOR_CHIP_LIMIT=8;
const KIND_ORDER:Record<OrderingSource["kind"],number>={GENERAL:0,CN_REGULAR:1,CN_CUSTOM:2,VENDOR:3};

/**
 * Sources laid out as tags, one click picks (user 2026-10-27: the two-level drop-down was too long
 * for 加入叫貨單). The company's own sources, then vendors in the member's tab order with a search box.
 */
export function OrderingSourceChips({sources,value,onChange,draftSourceIds=[],vendorOrder=[]}:{
 sources:OrderingSource[];value:number;onChange:(id:number)=>void;draftSourceIds?:readonly number[];vendorOrder?:readonly number[];
}){
 const [query,setQuery]=useState("");
 const active=useMemo(()=>sources.filter(s=>s.isActive),[sources]);
 const withDraft=new Set(draftSourceIds);
 const internal=active.filter(s=>s.kind!=="VENDOR").sort((a,b)=>KIND_ORDER[a.kind]-KIND_ORDER[b.kind]||a.sortOrder-b.sortOrder||a.id-b.id);
 const rank=(id:number)=>{const i=vendorOrder.indexOf(id);return i<0?Number.MAX_SAFE_INTEGER:i};
 const search=query.trim().toLocaleLowerCase();
 const allVendors=active.filter(s=>s.kind==="VENDOR").sort((a,b)=>rank(a.id)-rank(b.id)||a.sortOrder-b.sortOrder||a.id-b.id);
 // Production has ~26 vendors: without a search only the most recently used ones are chips (vendorOrder is recent use,
 // else sortOrder); the selected vendor always stays visible. The 全部廠商 list and the search reach every vendor.
 const top=allVendors.slice(0,VENDOR_CHIP_LIMIT),selected=allVendors.find(s=>s.id===value);
 const vendors=search?allVendors.filter(s=>s.name.toLocaleLowerCase().includes(search)):selected&&!top.includes(selected)?[...top,selected]:top;
 const byName=[...allVendors].sort((a,b)=>a.name.localeCompare(b.name,"zh-Hant")||a.id-b.id);
 const chip=(s:OrderingSource)=><button key={s.id} type="button" className="cy-source-chip" aria-pressed={value===s.id} onClick={()=>onChange(s.id)}>
  {s.name}{withDraft.has(s.id)?<span className="cy-source-chip-dot" aria-label="有草稿"/>:null}</button>;
 return <div className="cy-source-chips">
  <div className="cy-source-chips-group"><span className="cy-source-chips-label">公司</span>
   <div className="cy-source-chips-row">{internal.map(s=>chip(s))}</div></div>
  <div className="cy-source-chips-group"><span className="cy-source-chips-label">廠商</span>
   <div className="cy-source-chips-vendors">
    <div className="cy-source-chips-find">
     <SearchInput className="cy-source-chips-search" value={query} placeholder="搜尋廠商" aria-label="搜尋廠商"
      onChange={setQuery} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();e.stopPropagation();if(vendors.length===1)onChange(vendors[0].id)}}}/>
     <select className="cy-op-input cy-source-chips-all" aria-label="全部廠商" value={selected?String(selected.id):""} onChange={e=>{if(e.target.value)onChange(Number(e.target.value))}}>
      <option value="">全部廠商</option>{byName.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
     </select>
    </div>
    <div className="cy-source-chips-row">{vendors.length?vendors.map(s=>chip(s)):<span className="cy-source-chips-empty">沒有符合的廠商</span>}</div>
   </div></div>
 </div>;
}
