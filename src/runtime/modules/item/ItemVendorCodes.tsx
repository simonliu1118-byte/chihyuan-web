import {useEffect,useState} from "react";
import type {ItemVendorCode,ItemVendorSource} from "../../../../shared/item";
import {CompactTable} from "../../../ui/data/CompactTable";
import {useCompactLayout} from "../../../ui/foundation/useCompactLayout";
import {IconButton} from "../../../ui/actions/IconButton";
import {Icons} from "../../../ui/actions/icons";
import {SupplierLink} from "../supplier/SupplierDialog";
import {Field} from "../../../ui/forms/Field";
import {loadItemVendorSources} from "../../api/item-runtime-client";

/** 還沒選廠商的新列用 0。 */
export const NEW_VENDOR_ROW:ItemVendorCode={sourceId:0,sourceName:"",code:"",name:""};
/** 整列空白的新列不送出。 */
export const filledVendorCodes=(rows:readonly ItemVendorCode[])=>rows
 .map(row=>({sourceId:row.sourceId,code:row.code.trim(),name:row.name.trim()}))
 .filter(row=>row.sourceId||row.code||row.name);

/** 廠商品號（V0.35.7）：每家廠商一列；叫貨時填過的也會出現在這裡。 */
export function ItemVendorCodes({rows,onSupplier}:{rows:readonly ItemVendorCode[];onSupplier?:(id:number)=>void}){
 const vendor=(row:ItemVendorCode)=><SupplierLink id={row.supplierId} name={row.sourceName} onOpen={onSupplier}/>;
 const compact=useCompactLayout();
 if(compact)return <CompactTable label="廠商品號" empty="尚無廠商品號" columns={[{key:"vendor",label:"廠商",width:84},{key:"code",label:"廠商品號",width:104},{key:"name",label:"廠商品名"}]}
  rows={rows.map(row=>({key:row.sourceId,label:row.sourceName,cells:{vendor:vendor(row),code:row.code||"—",name:row.name||"—"}}))}/>;
 return <div className="cy-op-table-wrap"><table className="cy-op-table cy-item-vendors" aria-label="廠商品號">
  <thead><tr><th>廠商</th><th>廠商品號</th><th>廠商品名</th></tr></thead>
  <tbody>{rows.map(row=><tr key={row.sourceId}><td>{vendor(row)}</td><td>{row.code||"—"}</td><td>{row.name||"—"}</td></tr>)}
   {rows.length?null:<tr><td colSpan={3}>尚無廠商品號</td></tr>}</tbody>
 </table></div>;
}

export function ItemVendorCodesEditor({rows,busy,onChange}:{rows:readonly ItemVendorCode[];busy:boolean;onChange:(rows:ItemVendorCode[])=>void}){
 const [sources,setSources]=useState<readonly ItemVendorSource[]>([]),[failed,setFailed]=useState(false);
 useEffect(()=>{let live=true;loadItemVendorSources().then(list=>{if(live)setSources(list)},()=>{if(live)setFailed(true)});return()=>{live=false}},[]);
 const patch=(index:number,value:Partial<ItemVendorCode>)=>onChange(rows.map((row,i)=>i===index?{...row,...value}:row));
 const used=new Set(rows.map(row=>row.sourceId));
 return <div className="cy-item-vendor-edit">
  <table className="cy-item-wtable vendors" aria-label="廠商品號">
   <thead><tr><th scope="col">廠商</th><th scope="col">廠商品號</th><th scope="col">廠商品名</th><th scope="col"><span className="cy-sr-only">移除</span></th></tr></thead>
   <tbody>{rows.map((row,index)=>{
    const options=sources.filter(s=>s.id===row.sourceId||!used.has(s.id));
    return <tr key={index}>
     <td className="cy-item-ed"><Field label={"廠商 "+(index+1)} presentation="cell"><select className="cy-sheet-input" value={row.sourceId||""} disabled={busy}
       onChange={e=>{const id=Number(e.target.value);patch(index,{sourceId:id,sourceName:sources.find(s=>s.id===id)?.name??""})}}>
       <option value="" disabled>請選擇</option>
       {row.sourceId&&!options.some(s=>s.id===row.sourceId)?<option value={row.sourceId}>{row.sourceName}</option>:null}
       {options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select></Field></td>
     {([["code","廠商品號"],["name","廠商品名"]] as const).map(([key,label])=><td className="cy-item-ed" key={key}>
      <Field label={label+" "+(index+1)} presentation="cell"><input className="cy-sheet-input" value={row[key]} maxLength={200} disabled={busy}
       onChange={e=>patch(index,{[key]:e.target.value})}/></Field></td>)}
     <td className="ops"><IconButton variant="table" tone="danger" icon={Icons.remove} label="移除廠商" disabled={busy} onClick={()=>onChange(rows.filter((_,i)=>i!==index))}/></td>
    </tr>})}</tbody>
  </table>
  <div className="cy-item-wholesale-add"><button type="button" className="cy-op-button compact soft" disabled={busy||failed} onClick={()=>onChange([...rows,NEW_VENDOR_ROW])}>＋ 廠商</button>
   {failed?<span role="alert"> 讀不到廠商清單，請重新整理。</span>:null}</div>
 </div>;
}
