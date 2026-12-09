import {ITEM_FEE_CATEGORY_PLATFORMS,type ItemPlatformFeeSelection} from '../../../../shared/item-platform-fee-categories';
import type {ItemDetail,ItemCostTaxMode,ItemUnitConversionInput,ItemWholesalePrice,ItemOnlinePrice,ItemWebPlatform} from "../../../../shared/item";
import { ERP_PROFILE_GROUPS, erpProfileValue } from "../../../../shared/item-erp-sync";
import {RecordSheet,type SheetCell,type SheetRow} from "../../../ui/forms/RecordSheet";
import {InlineGridField} from "../../../ui/forms/InlineGridField";
import {IconButton} from "../../../ui/actions/IconButton";
import {Icons} from "../../../ui/actions/icons";
import "./item-sheet.css";

export interface ItemSheetDraft {
 baseUnit:string;
 costTaxMode:ItemCostTaxMode|null;storePrice:string;clinicPrice:string;notes:string;
 unitConversions:ItemUnitConversionInput[];
 wholesalePrices:ItemWholesalePrice[];
 onlinePrices:ItemOnlinePrice[];
 platformFeeCategories:ItemPlatformFeeSelection[];
}
const money=(value:string|null|undefined)=>value==null||value===""?"—":"$"+value;
export function ItemSheet({item,draft,editing,busy,canViewCost=false,canViewErpCost=false,platforms,onPatch,onAddConversion,onUpdateConversion,refreshing,onRefresh}:{
 item:ItemDetail|null;draft:ItemSheetDraft|null;editing:boolean;busy:boolean;
 canViewCost?:boolean;canViewErpCost?:boolean;platforms:readonly ItemWebPlatform[];
 refreshing?:boolean;onRefresh?:()=>void;
 onPatch:(partial:Partial<ItemSheetDraft>)=>void;
 onAddConversion:()=>void;
 onUpdateConversion:(index:number,field:"fromUnit"|"quantity",value:string)=>void;
}){
 const source=editing?draft:item;
 if(!source||!item)return null;
 const base=source.baseUnit;
 const conversions=source.unitConversions;
 const wholesale=source.wholesalePrices;
 const online=source.onlinePrices;
 const effectivePlatforms=platforms.filter(p=>p.isActive||online.some(v=>v.platformId===p.id));
 const input=(value:string,onChange:(value:string)=>void,aria:string,options?:{disabled?:boolean;decimal?:boolean})=>
   <input className="cy-op-input" aria-label={aria} value={value} disabled={busy||options?.disabled}
      inputMode={options?.decimal?"decimal":undefined} onChange={e=>onChange(e.target.value)}/>;
 const updateOnline=(platformId:number,value:string)=>{
  if(!draft)return;
  onPatch({onlinePrices:value===""?draft.onlinePrices.filter(p=>p.platformId!==platformId):
    [...draft.onlinePrices.filter(p=>p.platformId!==platformId),{platformId,price:value}]});
 };
 const updateWholesale=(index:number,patch:Partial<ItemWholesalePrice>)=>{
  if(!draft)return;
  onPatch({wholesalePrices:draft.wholesalePrices.map((row,i)=>i===index?{...row,...patch}:row)});
 };
 const conversionEditor=<div className="cy-item-conversion-mini">
  {conversions.map((row,index)=><div className="cy-item-conversion-mini-row" key={index}>
    <span>1</span>
    {input(row.fromUnit,value=>onUpdateConversion(index,"fromUnit",value),"換算單位 "+(index+1))}
    <span>=</span>
    {input(row.quantity,value=>onUpdateConversion(index,"quantity",value),"換算數量 "+(index+1),{decimal:true})}
    <span>{base}</span>
    <IconButton variant="table" tone="danger" icon={Icons.remove} label="移除換算" disabled={busy}
      onClick={()=>draft&&onPatch({unitConversions:draft.unitConversions.filter((_,i)=>i!==index)})}/>
  </div>)}
  <button className="cy-op-button compact soft" type="button" disabled={busy} onClick={onAddConversion}>＋ 換算</button>
 </div>;
 const wholesaleEditor=<div className="cy-item-wholesale-mini">
   {wholesale.map((row,index)=><div className="cy-item-wholesale-mini-row" key={index}>
    {input(row.unit,value=>updateWholesale(index,{unit:value}),"批發單位 "+(index+1))}
    {input(row.price,value=>updateWholesale(index,{price:value}),"批發價格 "+(index+1),{decimal:true})}
    <IconButton variant="table" tone="danger" icon={Icons.remove} label="移除批發價" disabled={busy}
      onClick={()=>draft&&onPatch({wholesalePrices:draft.wholesalePrices.filter((_,i)=>i!==index).map((v,i)=>({...v,sortOrder:i}))})}/>
   </div>)}
   <button className="cy-op-button compact soft" type="button" disabled={busy}
    onClick={()=>draft&&onPatch({wholesalePrices:[...draft.wholesalePrices,{unit:"",price:"",sortOrder:draft.wholesalePrices.length}]})}>＋ 批發價</button>
  </div>;
 const erp = (key:keyof NonNullable<ItemDetail["erpProfile"]>["fields"]) => erpProfileValue(item.erpProfile?.fields[key]);
 const read = (key:keyof NonNullable<ItemDetail["erpProfile"]>["fields"]):SheetCell=>({label:key,view:erp(key)});
 const grid = (cells:SheetCell[]):SheetRow=>({columns:`repeat(${cells.length},minmax(0,1fr))`,cells});
 const stock = <div className="cy-item-inline-actions"><span className="cy-nowrap">{erp("庫存數量")||"—"}</span>
  {onRefresh&&!editing?<button type="button" className="cy-op-button compact" onClick={onRefresh} disabled={refreshing||busy}
    aria-busy={refreshing||undefined}>即時庫存查詢</button>:null}</div>;
 const fields:SheetRow[]=[
  grid([{label:"品號",mono:true,view:item.itemNo},{label:"品名",view:item.name},{label:"規格",view:item.spec},{label:"單位",view:base}]),
  grid([read("商品描述"),read("條碼編號"),{label:"庫存數量",view:stock},{label:"新品號（預定）",mono:true,view:item.plannedItemNo}]),
  grid([read("會計分類"),read("會計分類名稱"),read("POS分類"),read("POS分類名稱"),read("商品分類"),{label:"商品分類名稱",view:erp("商品分類名稱")||item.category?.name}]),
  grid([{label:"單位換算",editable:true,view:conversions.map(row=>row.fromUnit+"="+row.quantity+row.toUnit).join("　"),edit:editing?conversionEditor:undefined},
    read("標準售價"),read("售價定價一"),read("零售價"),...(canViewErpCost?[read("標準進價")]:[])]),
  grid([
    ...(canViewCost?[{label:"成本稅別",editable:true,view:source.costTaxMode==="exclusive"?"未稅（外加）":source.costTaxMode==="inclusive"?"含稅":source.costTaxMode==="no_tax"?"不計稅":"—",
     edit:editing&&canViewCost?<select className="cy-op-input" aria-label="成本稅別" value={draft!.costTaxMode??""} disabled={busy}
      onChange={e=>onPatch({costTaxMode:(e.target.value||null) as ItemCostTaxMode|null})}>
       <option value="" disabled>請選擇</option><option value="inclusive">含稅</option><option value="exclusive">未稅（外加）</option><option value="no_tax">不計稅</option>
      </select>:undefined}]:[]),
    {label:"門市價",editable:true,view:money(source.storePrice),edit:editing?input(draft!.storePrice,value=>onPatch({storePrice:value}),"門市價",{decimal:true}):undefined},
    {label:"診所價",editable:true,view:money(source.clinicPrice),edit:editing?input(draft!.clinicPrice,value=>onPatch({clinicPrice:value}),"診所價",{decimal:true}):undefined},
    {label:"批發價",editable:true,view:wholesale.length?wholesale.map(row=>row.unit+money(row.price)).join(" / "):"—",
     edit:editing?wholesaleEditor:undefined},
    {label:"網路價",editable:true,view:effectivePlatforms.filter(p=>online.some(row=>row.platformId===p.id))
      .map(p=>p.name+money(online.find(row=>row.platformId===p.id)?.price)).join(" / ")||"—",
     edit:editing?<InlineGridField label="網路價" disabled={busy} cells={effectivePlatforms.map(p=>({
       id:p.id,label:p.name,value:online.find(row=>row.platformId===p.id)?.price??""
     }))} onChange={updateOnline}/>:undefined},
  ]),
  // 蝦皮品類 : Mo+品類 : 備註 = 1:1:2 on one row (user 2026-12-09).
  {columns:"minmax(0,1fr) minmax(0,1fr) minmax(0,2fr)",cells:[...ITEM_FEE_CATEGORY_PLATFORMS.map(({platformId,label})=>{
    const options=platforms.find(p=>p.id===platformId)?.feeCategories??[];
    const selected=(source.platformFeeCategories??[]).find(p=>p.platformId===platformId)?.categoryId??'';
    return {label,editable:true,view:options.find(o=>o.id===selected)?.name??'—',
      edit:editing?<select className="cy-op-input" aria-label={label} value={selected} disabled={busy||!options.length}
        onChange={e=>onPatch({platformFeeCategories:[...(draft!.platformFeeCategories??[]).filter(c=>c.platformId!==platformId),
          ...(e.target.value?[{platformId,categoryId:e.target.value}]:[])]})}>
        <option value="">{options.length?'未選擇（選填）':'請先設定此平台品類費率'}</option>
        {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
      </select>:undefined} as SheetCell;
  }),{label:"備註",editable:true,view:source.notes,
    edit:editing?<textarea className="cy-op-input" aria-label="備註" rows={2} disabled={busy}
     value={draft!.notes} onChange={e=>onPatch({notes:e.target.value})}/>:undefined}]},
 ];
 const costs:SheetRow[]=[];
 if(canViewErpCost) for(let i=1;i<ERP_PROFILE_GROUPS.進價與成本.length;i+=4)
   costs.push(grid(ERP_PROFILE_GROUPS.進價與成本.slice(i,i+4).map(read)));
 const more = [
   {label:"管理",rows:[grid(ERP_PROFILE_GROUPS.管理.map(read))]},
   {label:"採購",rows:[grid(ERP_PROFILE_GROUPS.採購.slice(0,5).map(read)),grid(ERP_PROFILE_GROUPS.採購.slice(5).map(read))]},
   {label:"售價",rows:[grid(ERP_PROFILE_GROUPS.售價.slice(2,7).map(read)),grid(ERP_PROFILE_GROUPS.售價.slice(8).map(read))]},
   ...(costs.length?[{label:"進價與成本",rows:costs}]:[]),
 ];
 return <div className="cy-item-erp-sheet">
   <p className="cy-item-editable-legend">▲ 可在網站修改</p>
   <RecordSheet label="商品資料" editing={editing} rows={fields}/>
   <details className="cy-item-erp-more">
     <summary>更多 ERP 資料</summary>
     {more.map(group=><section className="cy-item-erp-group" key={group.label}>
       <h3>{group.label}</h3><RecordSheet label={group.label} editing={false} rows={group.rows}/>
     </section>)}
     {!!item.erpWarehouses?.length && <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt">
       <thead><tr><th>庫別</th><th>庫性</th><th>儲位</th><th>安全存量</th><th>補貨點</th><th>經濟批量</th></tr></thead>
       <tbody>{item.erpWarehouses.map(row=><tr key={row.warehouse_code}>
         <td data-label="庫別" data-priority="title">{[row.warehouse_code,row.warehouse_name].filter(Boolean).join(" ")}</td>
         <td data-label="庫性">{row.warehouse_kind||"—"}</td><td data-label="儲位">{row.location||"—"}</td>
         <td data-label="安全存量" className="cy-nowrap">{row.safety_stock||"—"}</td><td data-label="補貨點" className="cy-nowrap">{row.reorder_point||"—"}</td>
         <td data-label="經濟批量" className="cy-nowrap">{row.economic_quantity||"—"}</td>
       </tr>)}</tbody>
     </table></div>}
   </details>
 </div>;
}
