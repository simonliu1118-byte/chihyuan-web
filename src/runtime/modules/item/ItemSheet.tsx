import {SupplierLink} from "../supplier/SupplierDialog";
import {CompactTable} from "../../../ui/data/CompactTable";
import {useCompactLayout} from "../../../ui/foundation/useCompactLayout";
import { useState, type ReactNode } from "react";
import {ITEM_FEE_CATEGORY_PLATFORMS,type ItemPlatformFeeSelection} from '../../../../shared/item-platform-fee-categories';
import type {ItemDetail,ItemCostTaxMode,ItemUnitConversionInput,ItemWholesalePrice,ItemOnlinePrice,ItemWebPlatform,ItemVendorCode} from "../../../../shared/item";
import { ERP_PROFILE_GROUPS, erpProfileValue } from "../../../../shared/item-erp-sync";
import {RecordSheet,type SheetCell,type SheetRow} from "../../../ui/forms/RecordSheet";
import {formatDate,formatDateTime} from "../../../ui/foundation/format";
import {Dialog} from "../../../ui/overlays/Dialog";
import {ErpQueryRows} from "../ErpQueryRows";
import {Field} from "../../../ui/forms/Field";
import {IconButton} from "../../../ui/actions/IconButton";
import {Icons} from "../../../ui/actions/icons";
import {ItemConversionDialog} from "./ItemConversionDialog";
import {ItemVendorCodes,ItemVendorCodesEditor} from "./ItemVendorCodes";
import {GroupedNumber} from "../../../ui/primitives/GroupedNumber";
import "./item-sheet.css";
import "./item-photo.css";
import {PRICE_DESK_NO_ACCESS,priceDeskItemUrl,type PriceDeskLink} from "./price-desk-link";

export interface ItemSheetDraft {
 baseUnit:string;
 costTaxMode:ItemCostTaxMode|null;clinicPrice:string;notes:string;
 unitConversions:ItemUnitConversionInput[];
 wholesalePrices:ItemWholesalePrice[];
 onlinePrices:ItemOnlinePrice[];
 platformFeeCategories:ItemPlatformFeeSelection[];
 vendorCodes?:ItemVendorCode[];
}
type ErpKey=keyof NonNullable<ItemDetail["erpProfile"]>["fields"];

/** 12,345.5 style grouping for prices and stock: the commas are drawn by CSS and never copied. */
const group=(value:string|null|undefined):ReactNode=>value==null||value===""?"":<GroupedNumber value={value}/>;
const joined=(...parts:(string|null|undefined)[])=>parts.filter(Boolean).join(" ");
/** ERP 日期（YYYY/MM/DD 或 YYYY-MM-DD）；沒有日期顯示 —。 */
const erpDate=(value:string|null|undefined)=>value?formatDate(value.replaceAll("/","-")):"—";
const taxLabel=(mode:ItemCostTaxMode|null|undefined)=>mode==="exclusive"?"未稅（外加）":mode==="inclusive"?"含稅":mode==="no_tax"?"不計稅":"";

/** One labelled cell of the 商品 sheet. `editable` draws the ▲ corner. */
function Cell({label,tag,editable,className="",children}:{label:string;tag?:ReactNode;editable?:boolean;className?:string;children:ReactNode}){
 return <div className={"cy-item-cell"+(editable?" cy-item-ed":"")+(className?" "+className:"")} data-label={label}>
  <div className="cy-item-cell-head"><span>{label}</span>{tag}</div>
  {children}
 </div>;
}
const text=(value:ReactNode,mono=false)=><div className={"cy-item-cell-body"+(mono?" mono":"")}><span className="cy-item-text">{value||"—"}</span></div>;
const wrapText=(value:ReactNode)=><div className="cy-item-cell-body wrap"><span>{value||"—"}</span></div>;

/** One row of a 售價與成本 card: muted label, value; `ed` draws the ▲ corner on the value. */
function Row({label,children,num,ed,className=""}:{label:ReactNode;children:ReactNode;num?:boolean;ed?:boolean;className?:string}){
 return <div className={"cy-item-line"+(className?" "+className:"")}>
  <span className="cy-item-k">{label}</span>
  <span className={"cy-item-x"+(num?" n":"")+(ed?" cy-item-ed":"")}>{children}</span>
 </div>;
}

/** 單位換算 cell: the text plus a ✎ button that opens the conversion dialog (editing only). */
function ConversionCell({summary,editing,busy,baseUnit,rows,onApply}:{
 summary:string;editing:boolean;busy:boolean;baseUnit:string;rows:readonly ItemUnitConversionInput[];
 onApply:(rows:ItemUnitConversionInput[])=>void;
}){
 const [open,setOpen]=useState(false);
 return <Cell label="單位換算" editable>
  <div className="cy-item-cell-body spread">
   <span className={"cy-item-text"+(editing?" cy-item-link":"")}>{summary||"—"}</span>
   {editing?<IconButton variant="table" icon={Icons.edit} label="編輯單位換算" disabled={busy} onClick={()=>setOpen(true)}/>:null}
  </div>
  {open?<ItemConversionDialog baseUnit={baseUnit} rows={rows} busy={busy} onClose={()=>setOpen(false)}
    onApply={next=>{onApply(next);setOpen(false)}}/>:null}
 </Cell>;
}

/** 批號庫存按鈕與視窗（V0.34.48）：最近一次從 ERP 讀到的各批數量與有效日期。 */
function BatchStock({item}:{item:ItemDetail}){
 const [open,setOpen]=useState(false);
 const stored=item.erpBatches;
 return <>
  <button type="button" className="cy-op-button compact cy-item-mini-button" onClick={()=>setOpen(true)}>批號庫存</button>
  {open?<Dialog open size="medium" title={`批號庫存｜${item.itemNo}`} description={stored?`高雄 ERP 同步 ${formatDateTime(stored.readAt)}`:undefined} onClose={()=>setOpen(false)}>
   {stored?.rows.length?<ErpQueryRows label="批號庫存" columns={["批號","庫存數量","入庫日","有效日期"]} columnWidths={["auto","110px","130px","130px"]} numericColumns={[1]}
     rows={stored.rows.map(b=>[b.batchNo,b.quantity,b.inDate,b.expiryDate])}/>
    :<p>{stored?"目前沒有批號庫存。":"還沒有讀過批號庫存，今晚同步後或按「ERP操作」的「立即同步」就會有。"}</p>}
  </Dialog>:null}
 </>;
}

/** 品類路徑只在「›」之後可換行，不從詞中間斷開；縮小一號（user 2026-12-15）。 */
function categoryPath(name:string|null|undefined){
 if(!name)return "—";
 const parts=name.split("›");
 return <>{parts.map((part,i)=><span key={i}>{part}{i<parts.length-1?<>›<wbr/></>:null}</span>)}</>;
}
export function ItemSheet({item,draft,editing,busy,photoBox,photoEditor,canViewCost=false,canViewErpCost=false,platforms,onPatch,refreshing,onRefresh,priceDesk=null,onSupplier}:{
 item:ItemDetail|null;draft:ItemSheetDraft|null;editing:boolean;busy:boolean;
 photoBox?:ReactNode;photoEditor?:ReactNode;
 canViewCost?:boolean;canViewErpCost?:boolean;platforms:readonly ItemWebPlatform[];
 priceDesk?:PriceDeskLink|null;
 /** 點主供應商或廠商品號的廠商；沒有叫貨權限就不給，顯示普通文字。 */
 onSupplier?:(id:number)=>void;
 refreshing?:boolean;onRefresh?:()=>void;
 onPatch:(partial:Partial<ItemSheetDraft>)=>void;
}){
 const compact=useCompactLayout();
 const source=editing?draft:item;
 if(!source||!item)return null;
 const base=source.baseUnit;
 const conversions=source.unitConversions;
 const wholesale=source.wholesalePrices;
 const online=source.onlinePrices;
 const effectivePlatforms=platforms.filter(p=>p.isActive||online.some(v=>v.platformId===p.id));
 const erp=(key:ErpKey)=>erpProfileValue(item.erpProfile?.fields[key]);
 const input=(value:string,onChange:(value:string)=>void,aria:string,options?:{decimal?:boolean})=>
  <Field label={aria} presentation="cell"><input className={"cy-sheet-input"+(options?.decimal?" n":"")} value={value} disabled={busy}
   inputMode={options?.decimal?"decimal":undefined} onChange={e=>onChange(e.target.value)}/></Field>;
 const updateOnline=(platformId:number,value:string)=>{
  if(!draft)return;
  onPatch({onlinePrices:value===""?draft.onlinePrices.filter(p=>p.platformId!==platformId):
    [...draft.onlinePrices.filter(p=>p.platformId!==platformId),{platformId,price:value}]});
 };
 const updateWholesale=(index:number,patch:Partial<ItemWholesalePrice>)=>{
  if(!draft)return;
  onPatch({wholesalePrices:draft.wholesalePrices.map((row,i)=>i===index?{...row,...patch}:row)});
 };
 const dash=(value:ReactNode)=>value||"—";
 const saleUnits=[...new Set([base,...conversions.flatMap(row=>[row.fromUnit,row.toUnit])].filter(Boolean))];
 const stock=<div className="cy-item-cell-body spread"><span className="cy-nowrap">{dash(group(erp("庫存數量")))}</span>
  {onRefresh&&!editing?<button type="button" className="cy-op-button compact cy-item-mini-button" onClick={onRefresh} disabled={refreshing||busy}
    aria-busy={refreshing||undefined}>即時庫存查詢</button>:null}</div>;
 const categoryName=(code:string,name:string,fallback?:string|null)=>joined(code,name||fallback);
 const conversionText=conversions.map(row=>row.fromUnit+"="+row.quantity+row.toUnit).join("　");

 const batchRaw=erp("批號管理").trim(),batchManaged=!!batchRaw&&!batchRaw.startsWith("N");

 const master=<div className="cy-item-master">
  <Cell label="品號">
   {text(item.itemNo,true)}</Cell>
  <Cell label="單位">{text(base)}</Cell>
  <ConversionCell summary={conversionText} editing={editing} busy={busy} baseUnit={base} rows={conversions}
   onApply={next=>onPatch({unitConversions:next})}/>
  <Cell label="庫存數量" className="stock" tag={batchManaged&&!editing?<BatchStock item={item}/>:undefined}>{stock}</Cell>
  <Cell label="商品描述" className="desc"><div className="cy-item-desc"><div className="cy-item-desc-text">{erp("商品描述")||"—"}</div></div></Cell>
  {photoBox?<Cell label="商品照片" className="photo" editable>{photoBox}</Cell>:null}
  <Cell label="品名" className="span2">{wrapText(item.name)}</Cell>
  <Cell label="規格" className="span2">{wrapText(item.spec)}</Cell>
  <Cell label="條碼編號">{text(erp("條碼編號"))}</Cell>
  <Cell label="商品分類">{text(categoryName(erp("商品分類"),erp("商品分類名稱"),item.category?.name??item.erpCategoryName))}</Cell>
  <Cell label="會計分類">{text(categoryName(erp("會計分類"),erp("會計分類名稱")))}</Cell>
  <Cell label="POS 分類">{text(categoryName(erp("POS分類"),erp("POS分類名稱")))}</Cell>
  <Cell label="批號管理" className="span2">{text(erp("批號管理"))}</Cell>
  <Cell label="有效天數" className="span2">{text(group(erp("有效天數")))}</Cell>
  <Cell label="備註" editable className="span4">
   {editing?<div className="cy-item-cell-body edit">{input(draft!.notes,value=>onPatch({notes:value}),"備註")}</div>
    :<div className="cy-item-cell-body"><span className="cy-item-text" title={source.notes??undefined}>{source.notes||"—"}</span></div>}
  </Cell>
 </div>;

 const pricesLeft=<div className="cy-item-col">
  <Row label="標準售價" num>{dash(group(erp("標準售價")))}</Row>
  <Row label="定價一（門市價）" num>{dash(group(erp("售價定價一")))}</Row>
  <Row label="定價二" num>{dash(group(erp("售價定價二")))}</Row>
  <Row label="定價三" num>{dash(group(erp("售價定價三")))}</Row>
  <Row label="定價四" num>{dash(group(erp("售價定價四")))}</Row>
  <Row label="定價五" num>{dash(group(erp("售價定價五")))}</Row>
  <Row label="定價六" num>{dash(group(erp("售價定價六")))}</Row>
 </div>;
 const pricesRight=<div className="cy-item-col">
  <Row label="零售價" num>{dash(group(erp("零售價")))}</Row>
  <Row label="診所價" num ed>{editing?input(draft!.clinicPrice,value=>onPatch({clinicPrice:value}),"診所價",{decimal:true}):dash(group(source.clinicPrice))}</Row>
  <div className="cy-item-line sub-head"><span className="cy-item-k">批發價</span></div>
  {editing?<div className="cy-item-wholesale-edit">
    <table className="cy-item-wtable" aria-label="批發價">
     <thead><tr><th scope="col">批發條件</th><th scope="col">單位</th><th scope="col" className="n">金額</th><th scope="col"><span className="cy-sr-only">移除</span></th></tr></thead>
     <tbody>{wholesale.map((row,index)=><tr key={index}>
      <td className="cy-item-ed">{input(row.condition,value=>updateWholesale(index,{condition:value}),"批發條件 "+(index+1))}</td>
      <td className="cy-item-ed"><Field label={"批發單位 "+(index+1)} presentation="cell"><select className="cy-sheet-input" value={row.unit} disabled={busy}
        onChange={e=>updateWholesale(index,{unit:e.target.value})}>
        {(saleUnits.includes(row.unit)?saleUnits:[...saleUnits,row.unit]).map(u=><option key={u} value={u}>{u}</option>)}
       </select></Field></td>
      <td className="cy-item-ed">{input(row.price,value=>updateWholesale(index,{price:value}),"批發價格 "+(index+1),{decimal:true})}</td>
      <td className="ops"><IconButton variant="table" tone="danger" icon={Icons.remove} label="移除批發價" disabled={busy}
       onClick={()=>onPatch({wholesalePrices:draft!.wholesalePrices.filter((_,i)=>i!==index).map((v,i)=>({...v,sortOrder:i}))})}/></td>
     </tr>)}</tbody>
    </table>
    <div className="cy-item-wholesale-add"><button type="button" className="cy-op-button compact soft" disabled={busy}
     onClick={()=>onPatch({wholesalePrices:[...draft!.wholesalePrices,{condition:"",unit:base,price:"",sortOrder:draft!.wholesalePrices.length}]})}>＋ 批發價</button></div>
   </div>
   :wholesale.length?wholesale.map((row,index)=><div className="cy-item-wrow" key={index}>
     <span className="cy-item-wcond">{row.condition?row.condition+"（"+row.unit+"）":row.unit}</span><span className="cy-item-wamt">{dash(group(row.price))}</span></div>)
    :<div className="cy-item-wrow"><span className="cy-item-wcond">—</span><span className="cy-item-wamt"/></div>}
 </div>;

 const catName=(p:ItemWebPlatform)=>p.feeCategories?.find(o=>o.id===(source.platformFeeCategories??[]).find(c=>c.platformId===p.id)?.categoryId)?.name;
 const priceOf=(p:ItemWebPlatform)=>online.find(row=>row.platformId===p.id)?.price??"";
 const pricedPlatforms=effectivePlatforms.filter(p=>{const v=priceOf(p);return v!==""&&Number(v)!==0});
 const unpricedPlatforms=effectivePlatforms.filter(p=>!pricedPlatforms.includes(p));
 const net=<div className="cy-item-card net">
  <div className="cy-item-card-head cy-item-card-head-row"><span>網路價</span>
   {!editing&&priceDesk&&priceDesk.state!=="loading"?(priceDesk.state==="allowed"
    ?<a className="cy-item-desk-link" href={priceDeskItemUrl(priceDesk.origin,item.itemNo)} target="_blank" rel="noopener noreferrer">價格觀測室</a>
    :<span className="cy-item-price-desk-denied"><button type="button" className="cy-item-desk-link" disabled title={PRICE_DESK_NO_ACCESS} aria-describedby="cy-item-price-desk-denied">價格觀測室</button>
      <span id="cy-item-price-desk-denied" className="cy-sr-only">{PRICE_DESK_NO_ACCESS}</span></span>):null}
  </div>
  <table className="cy-item-ptable" aria-label="網路價">
   <thead><tr><th scope="col">平台</th><th scope="col" className="n">售價</th><th scope="col">品類</th></tr></thead>
   <tbody>{(editing?effectivePlatforms:pricedPlatforms).map(p=>{
    const fee=ITEM_FEE_CATEGORY_PLATFORMS.find(f=>f.platformId===p.id);
    const options=p.feeCategories??[];
    const selected=(source.platformFeeCategories??[]).find(c=>c.platformId===p.id)?.categoryId??"";
    return editing
     ?<tr key={p.id}>
       <th scope="row" className="plat">{p.name}</th>
       <td className="cy-item-ed">{input(priceOf(p),value=>updateOnline(p.id,value),p.name+"售價",{decimal:true})}</td>
       <td className={fee?"cy-item-ed":undefined}>{fee?<Field label={fee.label} presentation="cell"><select className="cy-sheet-input" value={selected} disabled={busy||!options.length}
         onChange={e=>onPatch({platformFeeCategories:[...(draft!.platformFeeCategories??[]).filter(c=>c.platformId!==p.id),
          ...(e.target.value?[{platformId:p.id,categoryId:e.target.value}]:[])]})}>
          <option value="">{options.length?"未選擇":"未設定品類費率"}</option>
          {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
         </select></Field>:null}</td>
      </tr>
     :<tr key={p.id}>
       <th scope="row" className="plat">{p.name}</th>
       <td className="n">{group(priceOf(p))}</td>
       <td className="cat path">{fee?categoryPath(catName(p)):""}</td>
      </tr>;
   })}
   {!editing&&!pricedPlatforms.length?<tr><td colSpan={3} className="cat">尚無網路售價</td></tr>:null}
   {!editing&&unpricedPlatforms.length?<tr className="unpriced"><td colSpan={3} className="cat">不比價：{unpricedPlatforms.map(p=>p.name).join("、")}</td></tr>:null}
   </tbody>
  </table>
 </div>;

 // 最近進價 on one line (user 2026-12-09): 「(USD) 33 = (NTD) 1,000」; local currency shows only 「(NTD) 100」.
 const currency=erp("最近進價幣別").trim(), original=erp("最近進價原幣單價"), local=erp("最近進價本國幣");
 const isLocal=!currency||/^(NTD|TWD|NT\$?)$/i.test(currency);
 const recentCost=!original&&!local?"—":isLocal
  ?<span className="cy-nowrap">(NTD) {group(local||original)}</span>
  :<span className="cy-nowrap">({currency}) {group(original)||"—"} = (NTD) {group(local)||"—"}</span>;
 const costRows:ReactNode[]=[
  <Row key="supplier" label="主供應商"><SupplierLink id={item.mainSupplierId} name={joined(erp("主供應商"),erp("主供應商名稱"))} onOpen={onSupplier}/></Row>,
  ...(canViewErpCost?[
   <Row key="std" label="標準進價">{dash(group(erp("標準進價")))}</Row>,
  ]:[]),
  ...(canViewCost?[<Row key="tax" label="成本稅別" ed>{editing
   ?<Field label="成本稅別" presentation="cell"><select className="cy-sheet-input" value={draft!.costTaxMode??""} disabled={busy}
      onChange={e=>onPatch({costTaxMode:(e.target.value||null) as ItemCostTaxMode|null})}>
       <option value="" disabled>請選擇</option><option value="inclusive">含稅</option><option value="exclusive">未稅（外加）</option><option value="no_tax">不計稅</option>
      </select></Field>
   :dash(taxLabel(source.costTaxMode))}</Row>]:[]),
  ...(canViewErpCost?[
   <Row key="recent" label="最近進價">{recentCost}</Row>,
  ]:[]),
 ];

 const moneyKeys=new Set<string>([...ERP_PROFILE_GROUPS.售價,...ERP_PROFILE_GROUPS.進價與成本]);
 const read=(key:ErpKey):SheetCell=>({label:key,view:moneyKeys.has(key)?group(erp(key)):erp(key)});
 const grid=(cells:SheetCell[]):SheetRow=>({columns:`repeat(${cells.length},minmax(0,1fr))`,cells});
 const chunk=(keys:readonly ErpKey[],size:number)=>Array.from({length:Math.ceil(keys.length/size)},(_,i)=>grid(keys.slice(i*size,i*size+size).map(read)));
 const costDetail=ERP_PROFILE_GROUPS.進價與成本.slice(4) as readonly ErpKey[];
 const more=[
  {label:"管理",rows:[grid(ERP_PROFILE_GROUPS.管理.filter(key=>key!=="批號管理"&&key!=="有效天數").map(read))]},
  {label:"採購",rows:chunk((ERP_PROFILE_GROUPS.採購 as readonly ErpKey[]).filter(key=>key!=="主供應商"&&key!=="主供應商名稱"),4)},
  {label:"售價",rows:[grid((ERP_PROFILE_GROUPS.售價.slice(8) as readonly ErpKey[]).map(read))]},
  ...(canViewErpCost?[{label:"進價與成本",rows:chunk(costDetail,4)}]:[]),
 ];
 // 儲位可能是四碼或中文，多個儲位在 ERP 一律用「;」分開（使用者 2026-12-30）；整個標籤換行，單一儲位比格子長時才在標籤內折行。
 const locations=(value:string|null|undefined)=>{
  const codes=(value??"").split(/[;；]/).map(x=>x.trim()).filter(Boolean);
  return codes.length?<span className="cy-item-locations">{codes.map((code,i)=><span key={i}>{code}</span>)}</span>:"—";
 };
 const warehouses=!!item.erpWarehouses?.length && (compact?<CompactTable label="ERP 庫別" columns={[{key:"wh",label:"庫別"},{key:"loc",label:"儲位",width:92},{key:"safe",label:"安全存量",width:66,align:"right"},{key:"reorder",label:"補貨點",width:56,align:"right"}]}
       rows={item.erpWarehouses.map(row=>({key:row.warehouse_code,label:row.warehouse_name||row.warehouse_code,cells:{wh:[row.warehouse_code,row.warehouse_name].filter(Boolean).join(" "),loc:locations(row.location),safe:row.safety_stock||"—",reorder:row.reorder_point||"—"},
        details:[{label:"庫性",value:row.warehouse_kind},{label:"經濟批量",value:row.economic_quantity},{label:"最近入庫",value:erpDate(row.last_in_date)},{label:"最近出庫",value:erpDate(row.last_out_date)},{label:"上次盤點",value:erpDate(row.last_count_date)}]}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt">
       <thead><tr><th>庫別</th><th>庫性</th><th>儲位</th><th>安全存量</th><th>補貨點</th><th>經濟批量</th><th>最近入庫</th><th>最近出庫</th><th>上次盤點</th></tr></thead>
       <tbody>{item.erpWarehouses.map(row=><tr key={row.warehouse_code}>
         <td data-label="庫別" data-priority="title">{[row.warehouse_code,row.warehouse_name].filter(Boolean).join(" ")}</td>
         <td data-label="庫性">{row.warehouse_kind||"—"}</td><td data-label="儲位">{locations(row.location)}</td>
         <td data-label="安全存量" className="cy-nowrap">{row.safety_stock||"—"}</td><td data-label="補貨點" className="cy-nowrap">{row.reorder_point||"—"}</td>
         <td data-label="經濟批量" className="cy-nowrap">{row.economic_quantity||"—"}</td>
         <td data-label="最近入庫" className="cy-nowrap">{erpDate(row.last_in_date)}</td><td data-label="最近出庫" className="cy-nowrap">{erpDate(row.last_out_date)}</td>
         <td data-label="上次盤點" className="cy-nowrap">{erpDate(row.last_count_date)}</td>
       </tr>)}</tbody>
     </table></div>);
 return <div className={"cy-item-erp-sheet"+(editing?" is-editing":"")}>
   <section aria-label="基本資料"><div className="cy-item-section-head"><h3 className="cy-item-section-title">基本資料</h3>{editing?null:<span className="cy-item-editable-legend">▲ 可在網站修改</span>}</div>{master}{warehouses?<div className="cy-item-warehouses">{warehouses}</div>:null}{photoEditor}</section>
   <section aria-label="售價與成本"><h3 className="cy-item-section-title">售價與成本</h3>
    <div className="cy-item-cards">
     <div className="cy-item-card prices"><div className="cy-item-card-head">售價</div>
      <div className="cy-item-card-cols">{pricesLeft}{pricesRight}</div></div>
     {net}
     {costRows.length?<div className="cy-item-card cost"><div className="cy-item-card-head">進價與成本</div>{costRows}</div>:null}
    </div>
   </section>
   <section aria-label="廠商品號"><h3 className="cy-item-section-title">廠商品號</h3>
    {editing?<ItemVendorCodesEditor rows={draft!.vendorCodes??[]} busy={busy} onChange={next=>onPatch({vendorCodes:next})}/>:<ItemVendorCodes rows={item.vendorCodes??[]} onSupplier={onSupplier}/>}
   </section>
   <details className="cy-item-erp-more">
     <summary>更多 ERP 資料</summary>
     {more.map(g=><section className="cy-item-erp-group" key={g.label}>
       <h3>{g.label}</h3><RecordSheet label={g.label} editing={false} rows={g.rows}/>
     </section>)}
   </details>
 </div>;
}
