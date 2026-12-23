import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import type {Dispatch,SetStateAction} from "react";
import {EntryTable,EntryHeading} from "../../ui/forms/EntryTable";
import {Field} from "../../ui/forms/Field";
import {DateInput} from "../../ui/forms/DateInput";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {formatDate} from "../../ui/foundation/format";
import {parseScaled4,formatScaled4,formatMoney2} from "../../../shared/fixed-point";
import type {BomSummary} from "../../../shared/contractor-outsourcing";
import type {DeductionMode,FlowInspection,FlowOrder,FlowStockIn} from "../api/outsourcing-flow-client";
import {deductionModeLabel,deductionText,moneyText,qtyText,shortDate} from "./OutsourcingFlowView";

let nextKey=0;
/** Scaled4 value of a quantity box; blank is zero, anything unreadable is NaN. */
export function scaled(text:string):number{
  if(text.trim()==="")return 0;
  try{return parseScaled4(text.trim());}catch{return Number.NaN;}
}
const cell=(label:string,child:React.ReactElement,className?:string)=><td className={className}><Field label={label} presentation="cell">{child}</Field></td>;

/* ===== 收回驗收 ===== */
export interface InspectionLine {
  key:number;id:number|null;orderProductId:number;label:string;unit:string;allowedUnits:readonly string[];
  counted:string;passed:string;passedTouched:boolean;rework:string;deducted:string;
  mode:DeductionMode;value:string;reason:string;returned:string;lockUnit:boolean;lockDeduction:boolean;
}
export interface InspectionDraft {id:number|null;date:string;note:string;lines:InspectionLine[];direct:boolean;stockDate:string;erpNo:string;stockNote:string}

/** 合格 follows 點收 − 退回重做 − 接收扣款 until the user types in it. */
export function withPassed(line:InspectionLine):InspectionLine{
  if(line.passedTouched)return line;
  const counted=scaled(line.counted),rest=counted-scaled(line.rework)-scaled(line.deducted);
  return {...line,passed:line.counted.trim()===""||!Number.isFinite(rest)||rest<0?"":formatScaled4(rest)};
}
export function newInspectionDraft(order:FlowOrder,today:string):InspectionDraft{
  return {id:null,date:today,note:"",direct:false,stockDate:today,erpNo:"",stockNote:"",
    lines:order.products.map(p=>({key:++nextKey,id:null,orderProductId:p.id,label:p.item_no+" "+p.item_name,unit:p.unit,allowedUnits:p.allowed_units,
      counted:"",passed:"",passedTouched:false,rework:"",deducted:"",mode:"per_unit",value:"",reason:"",returned:"",lockUnit:false,lockDeduction:false}))};
}
export function inspectionDraftFrom(order:FlowOrder,inspection:FlowInspection):InspectionDraft{
  return {id:inspection.id,date:inspection.inspected_date,note:inspection.note??"",direct:false,stockDate:inspection.inspected_date,erpNo:"",stockNote:"",
    lines:inspection.items.map(it=>{
      const p=order.products.find(x=>x.id===it.order_product_id);
      const stocked=it.stocked_passed_qty+it.stocked_deducted_qty>0;
      const percent=it.deduction_mode==="percent";
      return {key:++nextKey,id:it.id,orderProductId:it.order_product_id,label:it.item_no+" "+it.name,unit:it.unit,allowedUnits:p?.allowed_units??[it.unit],
        counted:formatScaled4(it.counted_qty),passed:formatScaled4(it.passed_qty),passedTouched:true,rework:it.rework_qty?formatScaled4(it.rework_qty):"",
        deducted:it.deducted_qty?formatScaled4(it.deducted_qty):"",mode:it.deduction_mode??"per_unit",
        value:it.deduction_value==null?"":percent?String(it.deduction_value):formatMoney2(it.deduction_value),reason:it.reason??"",
        returned:it.rework_returned_qty?formatScaled4(it.rework_returned_qty):"",lockUnit:stocked,lockDeduction:it.stocked_deducted_qty>0};
    })};
}
/** The sum rule 合格＋退回重做＋接收扣款＝點收, in scaled4; `gap` is 點收 minus the three parts. */
export function inspectionGap(l:InspectionLine):number|null{
  const parts=[l.counted,l.passed,l.rework,l.deducted].map(scaled);
  if(parts.some(n=>!Number.isFinite(n)))return null;
  return parts[0]-parts[1]-parts[2]-parts[3];
}
export function inspectionPayload(d:InspectionDraft){
  const items=d.lines.filter(l=>l.counted.trim()!==""&&scaled(l.counted)>0).map(l=>({
    ...(l.id?{id:l.id}:{}),orderProductId:l.orderProductId,unit:l.unit,counted:l.counted.trim(),passed:l.passed.trim()||"0",rework:l.rework.trim()||"0",
    deducted:l.deducted.trim()||"0",...(scaled(l.deducted)>0?{deductionMode:l.mode,deductionValue:l.value.trim()}:{}),
    reason:l.reason.trim(),reworkReturned:l.returned.trim()||"0"}));
  return {date:d.date,note:d.note,items,...(d.direct&&!d.id?{stockIn:{date:d.stockDate,erpNo:d.erpNo,note:d.stockNote}}:{})};
}
/** First problem the form can see without the server (the server stays the authority). */
export function inspectionProblem(d:InspectionDraft):string|null{
  const lines=d.lines.filter(l=>l.counted.trim()!=="");
  if(!lines.length)return "請至少填一個成品的點收數量";
  for(const l of lines){
    if(!(scaled(l.counted)>0))return l.label+"：點收數量必須大於零";
    const gap=inspectionGap(l);
    if(gap===null)return l.label+"：數量格式錯誤";
    if(gap!==0)return l.label+"：合格＋退回重做＋接收扣款必須等於點收數量";
    if(scaled(l.deducted)>0&&l.value.trim()==="")return l.label+"：請填扣款值";
    if(scaled(l.deducted)>0&&l.mode==="percent"&&!/^\d{1,3}%?$/.test(l.value.trim()))return l.label+"：打折請填 0 到 100 的整數";
  }
  if(d.direct&&!d.id&&!d.stockDate)return "請填入庫日";
  return null;
}

export function InspectionBody({draft,setDraft,busy}:{draft:InspectionDraft;setDraft:Dispatch<SetStateAction<InspectionDraft|null>>;busy:boolean}){
  const patch=(key:number,change:Partial<InspectionLine>)=>setDraft(d=>d?{...d,lines:d.lines.map(l=>l.key===key?withPassed({...l,...change}):l)}:d);
  const head=(t:string)=><th scope="col"><EntryHeading>{t}</EntryHeading></th>;
  return <>
    <EntryTable label="收回驗收日期資料"><thead><tr>{head("收回日")}{head("備註")}</tr></thead><tbody><tr>
      {cell("收回日",<DateInput value={draft.date} onChange={v=>setDraft(d=>d?{...d,date:v}:d)}/>)}
      {cell("備註",<input className="cy-sheet-input" value={draft.note} onChange={e=>setDraft(d=>d?{...d,note:e.target.value}:d)}/>)}
    </tr></tbody></EntryTable>
    <EntryTable label="收回驗收明細" className="cy-out-inspection-table">
      <colgroup><col style={{width:140}}/><col style={{width:64}}/><col style={{width:76}}/><col style={{width:64}}/><col style={{width:78}}/><col style={{width:78}}/><col style={{width:92}}/><col style={{width:72}}/><col/><col style={{width:90}}/></colgroup>
      <thead><tr>{head("成品")}{head("點收")}{head("單位")}{head("合格")}{head("退回重做")}{head("接收扣款")}{head("扣款方式")}{head("扣款值")}{head("原因")}{head("其中重做回收")}</tr></thead>
      <tbody>{draft.lines.flatMap(l=>{
        const gap=inspectionGap(l),hasDeduction=scaled(l.deducted)>0;
        const rows=[<tr key={l.key}>
          <td className="cy-out-inspection-name">{l.label}</td>
          {cell("點收",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.counted} onChange={e=>patch(l.key,{counted:e.target.value})}/>)}
          {cell("單位",<select className="cy-sheet-input" disabled={busy||l.lockUnit||l.allowedUnits.length<2} value={l.unit} onChange={e=>patch(l.key,{unit:e.target.value})}>
            {l.allowedUnits.map(u=><option key={u} value={u}>{u}</option>)}</select>)}
          {cell("合格",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.passed} onChange={e=>patch(l.key,{passed:e.target.value,passedTouched:true})}/>)}
          {cell("退回重做",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.rework} onChange={e=>patch(l.key,{rework:e.target.value})}/>)}
          {cell("接收扣款",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.deducted} onChange={e=>patch(l.key,{deducted:e.target.value})}/>)}
          {cell("扣款方式",<select className="cy-sheet-input" disabled={busy||!hasDeduction||l.lockDeduction} value={l.mode} onChange={e=>patch(l.key,{mode:e.target.value as DeductionMode,value:""})}>
            {(Object.keys(deductionModeLabel) as DeductionMode[]).map(m=><option key={m} value={m}>{deductionModeLabel[m]}</option>)}</select>)}
          {cell("扣款值",<input className="cy-sheet-input is-number" inputMode="decimal" disabled={busy||!hasDeduction||l.lockDeduction} value={l.value}
            placeholder={l.mode==="percent"?"80 = 付八成":l.mode==="lump"?"總額（元）":"每件（元）"} onChange={e=>patch(l.key,{value:e.target.value})}/>)}
          {cell("原因",<input className="cy-sheet-input" value={l.reason} onChange={e=>patch(l.key,{reason:e.target.value})}/>)}
          {cell("其中重做回收",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.returned} onChange={e=>patch(l.key,{returned:e.target.value})}/>)}
        </tr>];
        if(l.counted.trim()!==""&&gap!==0)rows.push(<tr key={l.key+"-sum"} className="cy-out-sum-row"><td colSpan={10} role="alert" className="cy-out-sum-error">
          {gap===null?"數量格式錯誤":"合格＋退回重做＋接收扣款 與點收相差 "+qtyText(gap)+"，必須相等才能儲存"}</td></tr>);
        return rows;})}</tbody>
    </EntryTable>
    {!draft.id?<>
      <label className="cy-out-check cy-out-direct"><input type="checkbox" checked={draft.direct} onChange={e=>setDraft(d=>d?{...d,direct:e.target.checked}:d)}/> 直接入庫（存檔同時建立入庫單）</label>
      {draft.direct?<EntryTable label="直接入庫資料"><thead><tr>{head("入庫日")}{head("ERP 入庫單號")}{head("入庫備註")}</tr></thead><tbody><tr>
        {cell("入庫日",<DateInput value={draft.stockDate} onChange={v=>setDraft(d=>d?{...d,stockDate:v}:d)}/>)}
        {cell("ERP 入庫單號",<input className="cy-sheet-input" value={draft.erpNo} onChange={e=>setDraft(d=>d?{...d,erpNo:e.target.value}:d)}/>)}
        {cell("入庫備註",<input className="cy-sheet-input" value={draft.stockNote} onChange={e=>setDraft(d=>d?{...d,stockNote:e.target.value}:d)}/>)}
      </tr></tbody></EntryTable>:null}
    </>:null}
  </>;
}

/* ===== 入庫 ===== */
export interface StockInLine {
  key:number;inspectionItemId:number;orderProductId:number;label:string;date:string;unit:string;remP:number;remD:number;
  passed:string;deducted:string;bomId:number|null;noConsumption:boolean;finishedItemId:number;
}
export interface StockInDraft {date:string;erpNo:string;note:string;lines:StockInLine[]}
export function newStockInDraft(order:FlowOrder,inspectionItemIds:number[]|null,today:string):StockInDraft{
  const lines:StockInLine[]=[];
  for(const insp of order.inspections.filter(i=>!i.cancelled_at))for(const it of insp.items){
    if(inspectionItemIds&&!inspectionItemIds.includes(it.id))continue;
    if(it.remaining_passed_qty+it.remaining_deducted_qty<=0)continue;
    const p=order.products.find(x=>x.id===it.order_product_id);
    lines.push({key:++nextKey,inspectionItemId:it.id,orderProductId:it.order_product_id,label:it.name,date:insp.inspected_date,unit:it.unit,
      remP:it.remaining_passed_qty,remD:it.remaining_deducted_qty,passed:it.remaining_passed_qty?formatScaled4(it.remaining_passed_qty):"0",
      deducted:it.remaining_deducted_qty?formatScaled4(it.remaining_deducted_qty):"0",bomId:p?.bom_recipe_id??null,noConsumption:false,finishedItemId:it.item_id});
  }
  return {date:today,erpNo:"",note:"",lines};
}
export function stockInPayload(d:StockInDraft){
  return {date:d.date,erpNo:d.erpNo,note:d.note,items:d.lines.filter(l=>scaled(l.passed)+scaled(l.deducted)>0).map(l=>({
    inspectionItemId:l.inspectionItemId,passedQty:l.passed.trim()||"0",deductedQty:l.deducted.trim()||"0",
    ...(l.noConsumption?{bomRecipeId:null,noConsumption:true}:{bomRecipeId:l.bomId})}))};
}
export function stockInProblem(d:StockInDraft):string|null{
  if(!d.date)return "請填入庫日";
  let any=false;
  for(const l of d.lines){
    const p=scaled(l.passed),q=scaled(l.deducted);
    if(!Number.isFinite(p)||!Number.isFinite(q)||p<0||q<0)return l.label+"：數量格式錯誤";
    if(p>l.remP||q>l.remD)return l.label+"：入庫數量不可超過尚可入庫的數量";
    if(p+q>0)any=true;
  }
  return any?null:"請至少填一筆入庫數量";
}
export function StockInBody({draft,setDraft,boms,preview}:{draft:StockInDraft;setDraft:Dispatch<SetStateAction<StockInDraft|null>>;boms:readonly BomSummary[];
  preview:readonly {itemNo:string;itemName:string;quantity:string;unit:string}[]}){
  const patch=(key:number,change:Partial<StockInLine>)=>setDraft(d=>d?{...d,lines:d.lines.map(l=>l.key===key?{...l,...change}:l)}:d);
  const head=(t:string)=><th scope="col"><EntryHeading>{t}</EntryHeading></th>;
  return <>
    <EntryTable label="入庫資料"><thead><tr>{head("入庫日")}{head("ERP 入庫單號")}{head("備註")}</tr></thead><tbody><tr>
      {cell("入庫日",<DateInput value={draft.date} onChange={v=>setDraft(d=>d?{...d,date:v}:d)}/>)}
      {cell("ERP 入庫單號",<input className="cy-sheet-input" value={draft.erpNo} onChange={e=>setDraft(d=>d?{...d,erpNo:e.target.value}:d)}/>)}
      {cell("備註",<input className="cy-sheet-input" value={draft.note} onChange={e=>setDraft(d=>d?{...d,note:e.target.value}:d)}/>)}
    </tr></tbody></EntryTable>
    <EntryTable label="入庫明細" className="cy-out-stockin-table">
      <colgroup><col style={{width:74}}/><col/><col style={{width:150}}/><col style={{width:104}}/><col style={{width:140}}/><col style={{width:112}}/></colgroup>
      <thead><tr>{head("收回日")}{head("成品")}{head("尚可入庫")}{head("本次入庫合格")}{head("本次入庫扣款接收")}{head("BOM")}</tr></thead>
      <tbody>{draft.lines.map(l=><tr key={l.key}>
        <td className="cy-nowrap">{shortDate(l.date)}</td><td>{l.label}</td>
        <td className="is-number cy-nowrap"><span className="cy-out-remain">{l.remP?"合格 "+qtyText(l.remP):""}{l.remP&&l.remD?"・":""}{l.remD?"扣款 "+qtyText(l.remD):""}</span> {l.unit}</td>
        {cell("本次入庫合格",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.passed} disabled={l.remP===0} onChange={e=>patch(l.key,{passed:e.target.value})}/>)}
        {cell("本次入庫扣款接收",<input className="cy-sheet-input is-number" inputMode="decimal" value={l.deducted} disabled={l.remD===0} onChange={e=>patch(l.key,{deducted:e.target.value})}/>)}
        {cell("BOM",<select className="cy-sheet-input" value={l.noConsumption||l.bomId==null?"none":String(l.bomId)} onChange={e=>patch(l.key,e.target.value==="none"?{bomId:null,noConsumption:true}:{bomId:Number(e.target.value),noConsumption:false})}>
          <option value="none">不扣料</option>{boms.filter(b=>b.finishedItemId===l.finishedItemId&&(b.isActive||b.id===l.bomId)).map(b=><option key={b.id} value={b.id}>依 BOM 扣料</option>)}</select>)}
      </tr>)}</tbody>
    </EntryTable>
    {draft.lines.length===0?<p className="cy-op-empty">沒有可入庫的驗收明細。</p>:null}
    {preview.length?<div className="cy-op-subsection"><h3>預計從廠商庫存扣除</h3><p>{preview.map(p=>p.itemNo+" "+p.itemName+" "+p.quantity+" "+p.unit).join("、")}</p></div>:null}
  </>;
}

/* ===== 入庫單明細（唯讀） ===== */
export function StockInView({stockIn,order}:{stockIn:FlowStockIn;order:FlowOrder}){
  const compact=useCompactLayout();
  const statusLabel=(s:string|null)=>s==="paid"?"已付清":s==="confirmed"?"對帳已確認":s==="draft"?"對帳中":"待對帳";
  return <>
    <dl className="cy-out-facts">
      <div><dt>入庫單</dt><dd className="cy-mono">{stockIn.stock_in_ref}</dd></div>
      <div><dt>入庫日</dt><dd className="cy-nowrap">{formatDate(stockIn.stock_in_date)}</dd></div>
      <div><dt>ERP 入庫單號</dt><dd className="cy-mono">{stockIn.erp_no||"—"}</dd></div>
      <div><dt>代工單</dt><dd className="cy-mono">{order.outsourcing_ref}</dd></div>
      {stockIn.note?<div><dt>備註</dt><dd>{stockIn.note}</dd></div>:null}
    </dl>
    {compact?<CompactTable label="入庫明細" columns={[{key:"name",label:"成品"},{key:"passed",label:"合格",width:60,align:"right"},{key:"price",label:"單價",width:84,align:"right"},{key:"state",label:"對帳",width:68,align:"center"}]}
      rows={stockIn.items.map(it=>{const insp=order.inspections.flatMap(i=>i.items).find(x=>x.id===it.inspection_item_id);return {key:it.id,label:it.name,
        cells:{name:it.item_no+" "+it.name,passed:qtyText(it.passed_qty)+" "+it.unit,price:it.unit_price==null?"待填":formatScaled4(it.unit_price)+(it.pricing_unit?"／"+it.pricing_unit:""),
          state:<StatusChip tone={it.statement_status==="paid"?"success":it.statement_status?"info":"warning"}>{statusLabel(it.statement_status)}</StatusChip>},
        details:it.deducted_qty>0||it.deduction_amount>0?[{label:"扣款接收",wide:true,value:qtyText(it.deducted_qty)+" "+it.unit+(insp?"（"+deductionText(insp)+"）":"")},{label:"扣款金額",wide:true,value:"−"+moneyText(it.deduction_amount)}]:[]};})}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="入庫明細">
      <thead><tr><th>成品</th><th className="is-number">合格</th><th className="is-number">扣款接收</th><th className="is-number">單價</th><th className="is-number">扣款金額</th><th>對帳</th></tr></thead>
      <tbody>{stockIn.items.map(it=>{
        const insp=order.inspections.flatMap(i=>i.items).find(x=>x.id===it.inspection_item_id);
        return <tr key={it.id}><td data-label="成品" data-priority="title">{it.item_no} {it.name}</td>
          <td data-label="合格" className="is-number">{qtyText(it.passed_qty)} {it.unit}</td>
          <td data-label="扣款接收" className="is-number">{it.deducted_qty>0?qtyText(it.deducted_qty)+" "+it.unit+(insp?"（"+deductionText(insp)+"）":""):"0"}</td>
          <td data-label="單價" className="is-number">{it.unit_price==null?"待填":formatScaled4(it.unit_price)+(it.pricing_unit?"／"+it.pricing_unit:"")}</td>
          <td data-label="扣款金額" className="is-number">{it.deduction_amount>0?"−"+moneyText(it.deduction_amount):"0"}</td>
          <td data-label="對帳"><StatusChip tone={it.statement_status==="paid"?"success":it.statement_status?"info":"warning"}>{statusLabel(it.statement_status)}</StatusChip></td></tr>;})}</tbody></table></div>}
  </>;
}
