import {sortSalaryItems} from "./hr-salary-items";
import {useEffect,useState} from "react";
import {apiRequest} from "../../api/client";
import {Field} from "../../ui/forms/Field";
import {EntryTable} from "../../ui/forms/EntryTable";
import {IconButton} from "../../ui/actions/IconButton";
import {RowActions} from "../../ui/actions/RowActions";
import {Icons} from "../../ui/actions/icons";
import {MoneyInput} from "./MoneyInput";
import type {ExtraEarningInput} from "./hr-payroll-flow";

export interface ExtraRow {itemTypeId:string;amount:string}
interface Item {id:number;name:string;is_active:number;kind?:"allowance"|"bonus"}
/** 草稿的本月加給：空白列不送出；金額須為正整數。 */
export function extraPayload(rows:readonly ExtraRow[]):ExtraEarningInput[]|null{
 const out:ExtraEarningInput[]=[];
 for(const r of rows){
  if(!r.itemTypeId&&r.amount==="")continue;
  const amount=Number(r.amount);
  if(!r.itemTypeId||!Number.isInteger(amount)||amount<=0)return null;
  out.push({itemTypeId:Number(r.itemTypeId),amount});
 }
 return out;
}
export const extraRowsFrom=(list:readonly ExtraEarningInput[]|undefined):ExtraRow[]=>(list??[]).map(x=>({itemTypeId:String(x.itemTypeId),amount:String(x.amount)}));
/** 本月加給：表格式輸入（項目＋金額），儲存隨「計算／重新計算」一起送出。 */
export function HrPayrollExtras({rows,onChange,disabled}:{rows:ExtraRow[];onChange:(rows:ExtraRow[])=>void;disabled:boolean}){
 const [items,setItems]=useState<Item[]>([]),[loaded,setLoaded]=useState(false);
 useEffect(()=>{let live=true;apiRequest<Item[]>("/api/business/hr/settings/salary-item-types").then(v=>{if(live){setItems(v);setLoaded(true)}}).catch(()=>{});return()=>{live=false};},[]);
 const usable=sortSalaryItems(items.filter(i=>i.kind==='bonus'&&(i.is_active===1||rows.some(r=>r.itemTypeId===String(i.id)))));
 const set=(index:number,value:Partial<ExtraRow>)=>onChange(rows.map((r,i)=>i===index?{...r,...value}:r));
 return <section className="cy-pay-extras" aria-label="本月加給">
  <div className="cy-pay-extras-head"><h4>本月加給</h4>
   <button type="button" className="cy-op-button compact" disabled={disabled||!usable.length||rows.length>=10} onClick={()=>onChange([...rows,{itemTypeId:String(usable[0].id),amount:""}])}>＋ 新增</button></div>
  {loaded&&!usable.length?<p className="cy-pay-extras-empty">尚未設定獎金性質的薪資項目，請先到人事設定新增（例如：激勵獎金）。</p>:null}
  {rows.length?<EntryTable label="本月加給">
   <thead><tr><th>項目</th><th className="num">金額</th><th className="cy-hr-salary-op">操作</th></tr></thead>
   <tbody>{rows.map((row,index)=><tr key={index}>
    <td><Field label="加給項目" presentation="cell"><select className="cy-sheet-input" disabled={disabled} value={row.itemTypeId} onChange={e=>set(index,{itemTypeId:e.target.value})}>
     {usable.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></Field></td>
    <td><Field label="加給金額" presentation="cell"><MoneyInput disabled={disabled} value={row.amount} onChange={v=>set(index,{amount:v})}/></Field></td>
    <td className="cy-hr-salary-op"><RowActions><IconButton variant="table" icon={Icons.remove} tone="danger" label="移除加給" disabled={disabled} onClick={()=>onChange(rows.filter((_,i)=>i!==index))}/></RowActions></td>
   </tr>)}</tbody>
  </EntryTable>:null}
 </section>;
}
