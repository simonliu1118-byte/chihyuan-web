import {Field} from "../../ui/forms/Field";
import {RowActions} from "../../ui/actions/RowActions";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {lineAmount} from "../../../shared/store";
export type StoreDraftLine={key:number;itemCode:string;itemName:string;quantity:string;unitPrice:string;metadataMode:""|"BOOK"|"SPEC";publisher:string;author:string;specification:string;expanded:boolean};
export function StoreOrderLines({lines,onChange,onInsert,onRemove,onLookup}:{lines:StoreDraftLine[];onChange:(key:number,patch:Partial<StoreDraftLine>)=>void;onInsert:(index:number)=>void;onRemove:(key:number)=>void;onLookup:(line:StoreDraftLine)=>void}){
 return <>{lines.map((line,index)=><tr key={line.key} className="cy-store-entry-line">
  <td><Field label={"品號 "+(index+1)} presentation="cell"><input className="cy-ordering-cell" maxLength={40} value={line.itemCode} onBlur={()=>onLookup(line)} onChange={e=>onChange(line.key,{itemCode:e.target.value})}/></Field></td>
  <td><div className="cy-store-entry-name"><Field label={"品名 "+(index+1)} required presentation="cell"><input className="cy-ordering-cell" maxLength={200} value={line.itemName} onChange={e=>onChange(line.key,{itemName:e.target.value})}/></Field><button type="button" className="cy-op-button compact cy-store-item-expand" aria-label={"品項 "+(index+1)+" 補充資料"} aria-expanded={line.expanded} onClick={()=>onChange(line.key,{expanded:!line.expanded})}>{line.expanded?"▴":"▾"}</button></div>
   {line.expanded?<div className="cy-store-item-metadata"><div className="cy-store-item-metadata-mode" role="group" aria-label={"品項 "+(index+1)+" 補充類型"}>{([['BOOK','出版社／作者'],['SPEC','規格']] as const).map(([mode,label])=><button type="button" key={mode} className="cy-op-button compact" aria-pressed={(line.metadataMode||"BOOK")===mode} onClick={()=>onChange(line.key,{metadataMode:mode})}>{label}</button>)}</div>
    <div className="cy-store-item-metadata-fields">{line.metadataMode==="SPEC"?<Field label={"規格 "+(index+1)} presentation="cell"><input className="cy-ordering-cell" placeholder="規格" maxLength={200} value={line.specification} onChange={e=>onChange(line.key,{metadataMode:'SPEC',specification:e.target.value})}/></Field>:<>{(['publisher','author'] as const).map((key,i)=><Field key={key} label={["出版社","作者"][i]+" "+(index+1)} presentation="cell"><input className="cy-ordering-cell" placeholder={["出版社","作者"][i]} maxLength={120} value={line[key]} onChange={e=>onChange(line.key,{metadataMode:'BOOK',[key]:e.target.value})}/></Field>)}</>}</div>
   </div>:null}</td>
  <td><Field label={"數量 "+(index+1)} required presentation="cell"><input className="cy-ordering-cell" type="number" min="0.0001" step="any" value={line.quantity} onChange={e=>onChange(line.key,{quantity:e.target.value})}/></Field></td>
  <td><Field label={"單價 "+(index+1)} presentation="cell"><input className="cy-ordering-cell" type="number" min="0" step="1" value={line.unitPrice} onChange={e=>onChange(line.key,{unitPrice:e.target.value})}/></Field></td>
  <td className="cy-store-entry-line-amount"><span className="cy-ordering-cell-text">{line.unitPrice.trim()===""?"":lineAmount({quantity:Number(line.quantity)||0,unitPrice:Number(line.unitPrice)}).toLocaleString('zh-TW')}</span></td>
  <td><RowActions><IconButton label={"在品項 "+(index+1)+" 下方新增一列"} variant="table" icon={Icons.add} onClick={()=>onInsert(index)}/><IconButton label={"刪除品項 "+(index+1)} disabled={lines.length===1} variant="table" tone="danger" icon={Icons.remove} onClick={()=>onRemove(line.key)}/></RowActions></td>
 </tr>)}</>;
}
