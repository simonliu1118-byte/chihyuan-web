import { RecordActions } from "../../ui/actions/RecordActions";
import {CompactTable} from "../../ui/data/CompactTable";
import {useState,type ReactNode} from "react";
import {ProductionGauge} from "../../ui/data/StockGauge";
import {ExpandToggle} from "../../ui/data/ExpandToggle";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,RowActionSlot,rowActionsWidth} from "../../ui/actions/RowActions";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {ActionBar} from "../../ui/mobile/ActionBar";
import {formatDate} from "../../ui/foundation/format";
import {parseScaled4,formatScaled4} from "../../../shared/fixed-point";
import type {StatusTone} from "./status-flow";
import type {FlowInspection,FlowInspectionItem,FlowOrder,FlowStatus,DeductionMode} from "../api/outsourcing-flow-client";

/** Scaled4 quantity for display, up to four decimals. */
export const qtyText=(n:number)=>new Intl.NumberFormat("zh-TW",{maximumFractionDigits:4}).format(n/10000);
export const moneyText=(n:number|null|undefined)=>n==null?"—":new Intl.NumberFormat("zh-TW",{minimumFractionDigits:0,maximumFractionDigits:2}).format((n||0)/100);
/** MM/DD for compact tables (the full date goes in the tooltip). */
export const shortDate=(iso:string)=>iso.length>=10?iso.slice(5,7)+"/"+iso.slice(8,10):iso;

export const flowStatusLabel:Record<FlowStatus,string>={pending_issue:"待發料",in_production:"生產中",pending_stock_in:"待入庫",reworking:"重做中",delivered:"已交齊",closed:"已結案"};
export const flowStatusTone:Record<FlowStatus,StatusTone>={pending_issue:"warning",in_production:"info",pending_stock_in:"warning",reworking:"danger",delivered:"success",closed:"neutral"};
export const flowStatusOrder:readonly FlowStatus[]=["pending_issue","in_production","pending_stock_in","reworking","delivered","closed"];
export const deductionModeLabel:Record<DeductionMode,string>={per_unit:"每件扣",percent:"打折",lump:"整批扣"};

/** 「每件 −5」「付 80%」「整批 −300」：接收扣款的方式與數值。 */
export function deductionText(item:{deduction_mode:DeductionMode|null;deduction_value:number|null}):string{
  if(!item.deduction_mode||item.deduction_value==null)return "";
  if(item.deduction_mode==="percent")return "付 "+item.deduction_value+"%";
  return (item.deduction_mode==="per_unit"?"每件 −":"整批 −")+moneyText(item.deduction_value);
}

type BatchState="rework"|"pending"|"partial"|"stocked"|"cancelled";
const batchLabel:Record<BatchState,string>={rework:"退回重做",pending:"待入庫",partial:"部分入庫",stocked:"已入庫",cancelled:"已取消"};
const batchTone:Record<BatchState,StatusTone>={rework:"danger",pending:"warning",partial:"info",stocked:"success",cancelled:"neutral"};
export function batchState(insp:FlowInspection,it:FlowInspectionItem):BatchState{
  if(insp.cancelled_at)return "cancelled";
  const releasable=it.passed_qty+it.deducted_qty,stocked=it.stocked_passed_qty+it.stocked_deducted_qty;
  if(releasable===0)return "rework";
  if(stocked===0)return "pending";
  return it.remaining_passed_qty+it.remaining_deducted_qty>0?"partial":"stocked";
}

export interface OrderDetailProps {
  order:FlowOrder;
  billing:"single"|"monthly"|null;
  busy:boolean;
  compact:boolean;
  onEdit:()=>void;
  onIssue:()=>void;
  onInspect:()=>void;
  /** null = every inspection line that still has something to stock. */
  onStockIn:(inspectionItemIds:number[]|null)=>void;
  onEditInspection:(inspectionId:number)=>void;
  onCancelInspection:(inspectionId:number)=>void;
  onCancelIssue:(issueId:number)=>void;
  onOpenStockIn:(stockInId:number)=>void;
  onGoStatements:()=>void;
  /** 結案／重新開啟／刪除：桌面是並排的按鈕，手機收進共用 OverflowMenu。 */
  menu:ReactNode;
}

function Step({index,done,title,detail,onClick}:{index:number;done:boolean;title:string;detail:ReactNode;onClick?:()=>void}){
  const body=<><span className={"cy-out-step-dot"+(done?" done":"")} aria-hidden="true">{done?Icons.check:index}</span>
    <span className="cy-out-step-text"><strong>{title}</strong><span>{detail}</span></span></>;
  return onClick?<button type="button" className="cy-out-step is-link" onClick={onClick}>{body}</button>:<div className="cy-out-step">{body}</div>;
}

/** 代工單右側明細：標題列、四步驟、成品、收回驗收與入庫、發料紀錄。 */
export function OrderDetail(p:OrderDetailProps){
  const {order,busy,compact}=p;
  const [issuesOpen,setIssuesOpen]=useState(false);
  const live=order.issues.filter(i=>!i.cancelled_at),batches=order.inspections.filter(i=>!i.cancelled_at);
  const planned=order.products.reduce((t,x)=>t+x.planned_quantity,0),stocked=order.products.reduce((t,x)=>t+x.stocked_quantity,0);
  const counted=order.products.reduce((t,x)=>t+x.counted_quantity,0),pending=order.products.reduce((t,x)=>t+x.pending_stock_in_quantity,0);
  const sameUnit=new Set(order.products.map(x=>x.unit)).size<=1,unit=sameUnit?(order.products[0]?.unit??""):"";
  const total=(n:number)=>sameUnit?qtyText(n)+" "+unit:"";
  const unbilled=order.stockIns.filter(s=>!s.cancelled_at).flatMap(s=>s.items).filter(i=>!i.statement_status);
  const unbilledQty=unbilled.reduce((t,i)=>t+i.passed_qty+i.deducted_qty,0);
  const started=order.issues.length>0||order.inspections.length>0;
  const lastIssue=live.map(i=>i.issued_date).sort().at(-1);
  const pendingIds=batches.flatMap(b=>b.items).filter(i=>i.remaining_passed_qty+i.remaining_deducted_qty>0).map(i=>i.id);
  const canEdit=!started&&!order.closed_at;
  const stockInsOf=(itemId:number)=>order.stockIns.filter(s=>!s.cancelled_at&&s.items.some(x=>x.inspection_item_id===itemId));
  const button=(text:string,fn:()=>void,primary=false)=><button type="button" className={"cy-op-button compact"+(primary?" primary":"")} disabled={busy} onClick={fn}>{text}</button>;
  /** 桌機表格與手機緊密表格共用。 */
  type Inspection=(typeof order.inspections)[number];
  const canTouchInspection=(insp:Inspection)=>!insp.cancelled_at&&!order.closed_at;
  const stockInCell=(insp:Inspection,it:Inspection["items"][number])=>{const refs=stockInsOf(it.id),canStockIn=it.remaining_passed_qty+it.remaining_deducted_qty>0&&canTouchInspection(insp);return <>
              {refs.map(s=><button key={s.id} type="button" className="cy-out-ref" onClick={()=>p.onOpenStockIn(s.id)}>{shortDate(s.stock_in_date)}・{s.stock_in_ref}</button>)}
              {canStockIn?<button type="button" className="cy-op-button compact primary" disabled={busy} onClick={()=>p.onStockIn([it.id])}>入庫</button>:null}
              {!refs.length&&!canStockIn?"—":null}</>;};
  const inspectionActions=(insp:Inspection)=><RowActions>{canTouchInspection(insp)
              ?<><IconButton variant="table" icon={Icons.edit} label="修改驗收" tooltip="修改驗收" disabled={busy} onClick={()=>p.onEditInspection(insp.id)}/>
                {insp.items.every(x=>x.stocked_passed_qty+x.stocked_deducted_qty===0)
                  ?<IconButton variant="table" icon={Icons.cancel} tone="danger" label="取消驗收" tooltip="取消驗收" disabled={busy} onClick={()=>p.onCancelInspection(insp.id)}/>:<RowActionSlot/>}</>
              :<><RowActionSlot/><RowActionSlot/></>}</RowActions>;
  const issueAction=(r:(typeof order.issues)[number])=><RowActions>{r.cancelled_at||order.closed_at?<RowActionSlot/>
              :<IconButton variant="table" icon={Icons.cancel} tone="danger" label="取消發料" tooltip="取消發料" disabled={busy} onClick={()=>p.onCancelIssue(r.id)}/>}</RowActions>;

  const actions=<>
    {canEdit?button("修改",p.onEdit):null}
    {!order.closed_at?<>{button("發料",p.onIssue)}{button("收回驗收",p.onInspect,true)}</>:null}
  </>;
  return <div className="cy-out-detail">
    <div className="cy-record-header">
      <div><h2>{order.contractor_name_snapshot} <StatusChip tone={flowStatusTone[order.statusCode]}>{flowStatusLabel[order.statusCode]}</StatusChip></h2>
        <p className="cy-out-order-meta">{formatDate(order.order_date)} 開單 · {order.outsourcing_ref}{order.closed_reason?" · 結案原因："+order.closed_reason:""}</p></div>
      {compact?null:<RecordActions danger={p.menu}>{actions}</RecordActions>}
    </div>
    {compact?<ActionBar>{canEdit?button("修改",p.onEdit):null}{!order.closed_at?<>{button("發料",p.onIssue)}{button("收回驗收",p.onInspect,true)}</>:null}{p.menu}</ActionBar>:null}

    <div className="cy-out-steps" role="list" aria-label="代工流程">
      <Step index={1} done={live.length>0} title="發料" detail={live.length?live.length+" 批・最近 "+shortDate(lastIssue??""):"尚未發料"}/>
      <Step index={2} done={batches.length>0} title="收回驗收" detail={batches.length?batches.length+" 批・點收 "+total(counted):"尚未驗收"}/>
      <Step index={3} done={planned>0&&stocked>=planned} title="入庫" detail={sameUnit?qtyText(stocked)+"／"+qtyText(planned)+(pending>0?"・待入庫 "+qtyText(pending):""):(pending>0?"待入庫 "+qtyText(pending):"依成品計算")}/>
      <Step index={4} done={unbilled.length===0&&stocked>0} title="計價" onClick={p.onGoStatements}
        detail={stocked===0?"尚無入庫":unbilled.length?"待計價 "+total(unbilledQty)+(p.billing?"・"+(p.billing==="monthly"?"月結":"單次"):""):"已列入對帳單"}/>
    </div>

    <section className="cy-op-subsection"><h3>成品</h3>
      {compact?<CompactTable label="成品" columns={[{key:"name",label:"成品"},{key:"planned",label:"預計",width:62,align:"right"},{key:"passed",label:"合格",width:50,align:"right"},{key:"stocked",label:"已入庫",width:54,align:"right"}]}
        rows={order.products.map(x=>({key:x.id,label:x.item_name,cells:{name:x.item_no+" "+x.item_name,planned:qtyText(x.planned_quantity)+" "+x.unit,passed:qtyText(x.passed_quantity),stocked:qtyText(x.stocked_quantity)},
          actions:<><ProductionGauge planned={x.planned_quantity} delivered={x.stocked_quantity}/>{x.rework_quantity>0?<span className="cy-ct-step cy-out-rework">重做中 {qtyText(x.rework_quantity)}</span>:null}</>,
          details:[{label:"點收",value:qtyText(x.counted_quantity)},{label:"扣款接收",value:qtyText(x.deducted_quantity)},{label:"重做中",value:qtyText(x.rework_quantity)},{label:"BOM",value:x.bom_recipe_id?"有":"無"}]}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="成品">
        <thead><tr><th>成品</th><th>BOM</th><th className="is-number">預計</th><th className="is-number">點收</th><th className="is-number">合格</th><th className="is-number">扣款接收</th><th className="is-number">重做中</th><th className="is-number">已入庫</th><th>進度</th></tr></thead>
        <tbody>{order.products.map(x=><tr key={x.id}>
          <td data-label="成品" data-priority="title">{x.item_no} {x.item_name}</td><td data-label="BOM">{x.bom_recipe_id?"有":"無"}</td>
          <td data-label="預計" className="is-number">{qtyText(x.planned_quantity)} {x.unit}</td>
          <td data-label="點收" className="is-number">{qtyText(x.counted_quantity)}</td><td data-label="合格" className="is-number">{qtyText(x.passed_quantity)}</td>
          <td data-label="扣款接收" className="is-number">{qtyText(x.deducted_quantity)}</td>
          <td data-label="重做中" className={"is-number"+(x.rework_quantity>0?" cy-out-rework":"")}>{qtyText(x.rework_quantity)}</td>
          <td data-label="已入庫" className="is-number">{qtyText(x.stocked_quantity)}</td>
          <td data-label="進度"><ProductionGauge planned={x.planned_quantity} delivered={x.stocked_quantity}/></td>
        </tr>)}</tbody></table></div>}
    </section>

    <section className="cy-op-subsection">
      <div className="cy-out-subsection-head"><h3>收回驗收與入庫</h3>
        {!order.closed_at&&pendingIds.length>1?button("全部入庫",()=>p.onStockIn(null)):null}</div>
      {order.inspections.length?compact?<CompactTable label="收回驗收與入庫" columns={[{key:"date",label:"收回日",width:50},{key:"name",label:"成品"},{key:"counted",label:"點收",width:46,align:"right"},{key:"passed",label:"合格",width:46,align:"right"},{key:"state",label:"狀態",width:70,align:"center"}]}
        rows={order.inspections.flatMap(insp=>insp.items.map(it=>{const state=batchState(insp,it);return {key:insp.id+"-"+it.id,label:formatDate(insp.inspected_date)+" "+it.name,struck:!!insp.cancelled_at,
          cells:{date:shortDate(insp.inspected_date),name:it.name,counted:qtyText(it.counted_qty),passed:qtyText(it.passed_qty),state:<StatusChip tone={batchTone[state]}>{batchLabel[state]}</StatusChip>},
          actions:<><span className="cy-ct-step">入庫單</span>{stockInCell(insp,it)}{inspectionActions(insp)}</>,
          details:[{label:"收回日",value:formatDate(insp.inspected_date)},{label:"退回重做",value:qtyText(it.rework_qty)+(it.rework_returned_qty>0?"（含重做回收 "+qtyText(it.rework_returned_qty)+"）":"")},
            {label:"扣款接收",wide:true,value:it.deducted_qty>0?qtyText(it.deducted_qty)+"（"+deductionText(it)+"）":"0"}]};}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-out-table" aria-label="收回驗收與入庫">
        <colgroup><col/><col/><col/><col/><col/><col/><col/><col/><col style={{width:rowActionsWidth(2)}}/></colgroup>
        <thead><tr><th>收回日</th><th>成品</th><th className="is-number">點收</th><th className="is-number">合格</th><th className="is-number">扣款接收</th><th className="is-number">退回重做</th><th>狀態</th><th>入庫單</th><th className="is-center">操作</th></tr></thead>
        <tbody>{order.inspections.flatMap(insp=>insp.items.map((it,k)=>{
          const state=batchState(insp,it);
          return <tr key={insp.id+"-"+it.id} className={insp.cancelled_at?"cy-row-struck":undefined}>
            <td data-label="收回日" className="cy-nowrap" data-tooltip={k===0||compact?formatDate(insp.inspected_date):undefined}>{shortDate(insp.inspected_date)}</td>
            <td data-label="成品" data-priority="title">{it.name}</td>
            <td data-label="點收" className="is-number">{qtyText(it.counted_qty)}</td><td data-label="合格" className="is-number">{qtyText(it.passed_qty)}</td>
            <td data-label="扣款接收" className="is-number">{it.deducted_qty>0?qtyText(it.deducted_qty)+"（"+deductionText(it)+"）":"0"}</td>
            <td data-label="退回重做" className="is-number">{qtyText(it.rework_qty)}{it.rework_returned_qty>0?<> <span className="cy-out-returned">含重做回收 {qtyText(it.rework_returned_qty)}</span></>:null}</td>
            <td data-label="狀態"><StatusChip tone={batchTone[state]}>{batchLabel[state]}</StatusChip></td>
            <td data-label="入庫單"><div className="cy-out-stockin-cell">
              {stockInCell(insp,it)}
            </div></td>
            <td data-label="操作" className="is-center">{inspectionActions(insp)}</td>
          </tr>;}))}</tbody></table></div>:<p className="cy-op-empty">尚未收回驗收。</p>}
    </section>

    <section className="cy-op-subsection">
      <div className="cy-out-subsection-head"><h3>發料紀錄 <span className="cy-out-count">{live.length} 批</span></h3>
        <ExpandToggle variant="text" expanded={issuesOpen} label="發料紀錄" onToggle={()=>setIssuesOpen(v=>!v)}/></div>
      {issuesOpen?(order.issues.length?compact?<CompactTable label="發料紀錄" columns={[{key:"date",label:"日期",width:50},{key:"no",label:"品號",width:62},{key:"name",label:"料件"},{key:"qty",label:"數量",width:72,align:"right"},{key:"ops",label:"操作",width:44,align:"center"}]}
        rows={order.issues.map(r=>({key:r.id,label:formatDate(r.issued_date)+" 發料",struck:!!r.cancelled_at,cells:{date:shortDate(r.issued_date),ops:issueAction(r)},lines:r.items.map(it=>({no:it.item_no,name:it.name,qty:qtyText(it.quantity)+" "+it.unit})),
          actions:r.cancelled_at||r.note?<span className="cy-ct-note">{[r.cancelled_at?"已取消":"",r.note].filter(Boolean).join("・")}</span>:undefined}))}/>
        :<div className="cy-op-table-wrap"><table className="cy-op-table cy-group-table cy-rt cy-out-table" aria-label="發料紀錄">
        <colgroup><col span={5}/><col style={{width:rowActionsWidth(1)}}/></colgroup>
        <thead><tr><th>日期</th><th>品號</th><th>料件</th><th className="is-number">數量</th><th>備註</th><th className="is-center">操作</th></tr></thead>
        {order.issues.map(r=><tbody key={r.id}>{r.items.map((it,k)=><tr key={r.id+"-"+it.id} className={r.cancelled_at?"cy-row-struck":undefined}>
          {k===0||compact?<td rowSpan={compact?undefined:r.items.length} data-label="日期" className="cy-nowrap">{formatDate(r.issued_date)}</td>:null}
          <td data-label="品號" className="cy-mono">{it.item_no}</td><td data-label="料件" data-priority="title">{it.name}</td>
          <td data-label="數量" className="is-number">{qtyText(it.quantity)} {it.unit}</td>
          {k===0||compact?<><td rowSpan={compact?undefined:r.items.length} data-label="備註">{r.cancelled_at?"已取消":r.note??""}</td>
            <td rowSpan={compact?undefined:r.items.length} data-label="操作" className="is-center">{issueAction(r)}</td></>:null}
        </tr>)}</tbody>)}</table></div>:<p className="cy-op-empty">尚未發料。</p>):null}
    </section>
  </div>;
}

/** 左側清單的入庫進度條：已入庫 ÷ 預計（同單位時顯示數量）。 */
export function ListProgress({products}:{products:readonly {unit:string;planned_quantity:number;stocked_quantity:number}[]}){
  const planned=products.reduce((t,x)=>t+x.planned_quantity,0),stocked=products.reduce((t,x)=>t+x.stocked_quantity,0);
  const same=new Set(products.map(x=>x.unit)).size<=1;
  const percent=planned>0?Math.min(100,Math.round(stocked*100/planned)):0;
  return <><span className="cy-out-progress-text">{same?"入庫 "+qtyText(stocked)+"／"+qtyText(planned):"入庫 "+percent+"%"}</span>
    <span className="cy-out-progress" role="img" aria-label={"入庫進度 "+percent+"%"}><span style={{width:percent+"%"}}/></span></>;
}
export {parseScaled4,formatScaled4};
