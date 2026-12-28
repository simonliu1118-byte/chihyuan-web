import {SearchInput} from "../../ui/forms/SearchInput";
import {Field,CheckField,FormSection} from "../../ui/forms/Field";
import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,rowActionsWidth} from "../../ui/actions/RowActions";
import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {DataViewToolbar} from "../../ui/data/DataViewToolbar";
import {DateInput} from "../../ui/forms/DateInput";
import {apiRequest} from "../../api/client";
import {Dialog} from "../../ui/overlays/Dialog";
import {OrderingSourceChips} from "../../ui/OrderingSourceChips";
import {FeedbackBanner,useFeedbackMessage} from "../../ui/feedback/FeedbackProvider";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {pickDraft,CN_REGULAR_SECTIONS,type OrderingSection,type OrderingSource,type OrderingListRow,type OrderingOrder} from "../../../shared/ordering";
import { Loading } from "../../ui/feedback/Loading";
import { HistoryRangeError, resolveRestockRange, taipeiToday } from "../../../shared/erp-query-history";
import { ERP_RESTOCK_MAX_DAYS, type ErpRestockItem } from "../../../shared/erp-item-query";
import { parseErpCode } from "../../../shared/erp-name-search";
import { ErpItemDialog } from "./ErpItemDialog";
import { ErpJobStatus, showsData } from "./ErpJobStatus";
import type { ErpJob } from "./useErpJob";
import "./erp-item-query.css";

/** Every day of the range, YYYY-MM-DD, oldest first. */
function rangeDays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 86400000)
    days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}
const WEEKDAYS = "日一二三四五六";
const weekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
const quantity = (value: number) => Number.isFinite(value) ? value.toLocaleString("zh-TW", { maximumFractionDigits: 6 }) : "";
/** A quantity: 0 stays blank so what moved stands out (user 2026-10-21: the 0s were noise). */
const blankZero = (value: number) => value ? quantity(value) : "";
const giftNote = (gift: string | undefined) => Number(gift ?? 0) ? `含贈品 ${quantity(Number(gift))}` : undefined;

type Row = ErpRestockItem & { net: number; stockValue: number | null; short: boolean };
/** One row per 品號＋單位 (V0.31.4): the same 品號 can appear once for each 單位 it moved in. */
const rowKey = (row: Pick<ErpRestockItem, "itemCode" | "unit">) => row.itemCode + "\t" + row.unit;
/** 庫存 is shown with its own 單位 only when it differs from the row's (e.g. 「120 盒」 under a 箱 row). */
const foreignStockUnit = (row: Pick<ErpRestockItem, "unit" | "stockUnit">) => {
  const stockUnit = (row.stockUnit ?? "").trim();
  return stockUnit && stockUnit !== row.unit.trim() ? stockUnit : "";
};
type DraftHit={itemCode:string;orderId:number;status:"DRAFT"|"SENT";sourceId:number;sourceName:string;plannedSendDate:string|null;sentAt:string|null;quantityText:string;unit:string;section:string;remaining:number|null};
const monthDay=(iso:string|null|undefined)=>iso?iso.slice(5,10).replace("-","/"):"";
/** sent_at is a UTC timestamp; the slip shows its 台北 date. */
const taipeiDay=(at:string|null)=>at?new Date(Date.parse(at)+8*3600000).toISOString().slice(0,10):null;
const draftText=(d:Pick<DraftHit,"sourceName"|"plannedSendDate"|"quantityText"|"unit">)=>
  d.sourceName+" "+(d.plannedSendDate?monthDay(d.plannedSendDate):"未定日期")+" 草稿 "+d.quantityText+(d.unit?" "+d.unit:"");
/**
 * One line per slip that already holds the item: drafts as 「台北 11/05 草稿 3 盒」, sent orders still
 * waiting as 「台北 10/14 送出 未到 20 捲」 (user 2026-11-03: so the same item is not ordered twice).
 */
function holdingLines(hits:readonly DraftHit[]){
 const grouped=new Map<number,DraftHit[]>();
 for(const hit of hits)(grouped.get(hit.orderId)??(grouped.set(hit.orderId,[]),grouped.get(hit.orderId)!)).push(hit);
 const qty=(lines:DraftHit[],sent:boolean)=>lines.map(d=>(sent?quantity(d.remaining??0):d.quantityText)+(d.unit?" "+d.unit:"")).join("、");
 const groups=[...grouped.values()];
 return {
  drafts:groups.filter(g=>g[0].status==="DRAFT").map(g=>draftText({...g[0],quantityText:qty(g,false),unit:""})),
  pending:groups.filter(g=>g[0].status==="SENT").map(g=>g[0].sourceName+" "+monthDay(taipeiDay(g[0].sentAt))+" 送出 未到 "+qty(g,true)),
 };
}
type Sort = "CODE" | "NET" | "STOCK" | "SHORT";
const SORTS: { key: Sort; label: string }[] = [
  { key: "SHORT", label: "庫存不足優先" }, { key: "NET", label: "淨銷多→少" }, { key: "STOCK", label: "庫存少→多" }, { key: "CODE", label: "品號" },
];
/** 庫存 at or below 0, or below what the range sold net: the rows to look at for 進貨. */
const isShort = (stock: number | null, net: number) => stock !== null && (stock <= 0 || stock < net);
const byCode = (a: Row, b: Row) => a.itemCode.localeCompare(b.itemCode) || a.unit.localeCompare(b.unit);
/** A row without 庫存 sorts after every row with one. */
const stockOf = (r: Row) => r.stockValue ?? Number.MAX_SAFE_INTEGER;
const sorters: Record<Sort, (a: Row, b: Row) => number> = {
  CODE: byCode,
  NET: (a, b) => b.net - a.net || byCode(a, b),
  STOCK: (a, b) => stockOf(a) - stockOf(b) || byCode(a, b),
  // 庫存不足 first, the furthest below its 淨銷 at the top.
  SHORT: (a, b) => Number(b.short) - Number(a.short) || (stockOf(a) - a.net) - (stockOf(b) - b.net) || byCode(a, b),
};

function RestockTable({ from, to, items, canQueryItem, canOrdering, daily, onDailyChange, onAdded }: { from: string; to: string; items: readonly ErpRestockItem[]; canQueryItem: boolean;canOrdering:boolean;daily:boolean;onDailyChange:(value:boolean)=>void;onAdded:(message:string)=>void }) {
  const compact=useCompactLayout();
  const days = useMemo(() => rangeDays(from, to), [from, to]);
  const rows = useMemo<Row[]>(() => items.map(item => {
    const net = Number(item.sold) - Number(item.returned);
    const stockValue = item.stock == null ? null : Number(item.stock);
    // 庫存 counted in another 單位 than the row's cannot be compared with its 淨銷.
    return { ...item, net, stockValue, short: foreignStockUnit(item) ? false : isShort(stockValue, net) };
  }), [items]);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort>("SHORT");
  const [shortOnly, setShortOnly] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [addRow,setAddRow]=useState<Row|null>(null);
  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return rows.filter(r => (!shortOnly || r.short) && (!needle || r.itemCode.toLowerCase().includes(needle) || r.unit.toLowerCase().includes(needle) || r.itemName.toLowerCase().includes(needle)))
      .sort(sorters[sort]);
  }, [rows, filter, sort, shortOnly]);
  const shortCount = rows.filter(r => r.short).length;
  // 桌機表格與手機緊密表格共用。
  const codeCell = (row: Row, repeat: boolean) => repeat ? <span className="cy-restock-code-repeat">{row.itemCode}</span>
                  : canQueryItem && parseErpCode(row.itemCode)
                  ? <button type="button" className="cy-restock-code" onClick={() => setOpened(row.itemCode)}>{row.itemCode}</button>
                  : <strong>{row.itemCode}</strong>;
  const stockCell = (row: Row) => { const stockUnit = foreignStockUnit(row); return row.stockValue === null ? <span className="cy-restock-none">—</span>
                : <>{row.short ? <span className="cy-restock-short">{quantity(row.stockValue)}</span> : quantity(row.stockValue)}
                  {stockUnit ? <span className="cy-restock-stock-unit"> {stockUnit}</span> : null}</>; };
  const addAction = (row: Row) => <RowActions><IconButton icon={Icons.add} label="加入叫貨單" variant="table" onClick={()=>setAddRow(row)}/></RowActions>;
  return <>
    {compact?<DataViewToolbar searchValue={filter} onSearchChange={setFilter} searchLabel="篩選品號或品名"
      searchPlaceholder="篩選品號或品名"
      filters={<><label>排序 <select className="cy-op-input" value={sort} onChange={e=>setSort(e.target.value as Sort)}>
        {SORTS.map(x=><option key={x.key} value={x.key}>{x.label}</option>)}
      </select></label><CheckField label={`只看庫存不足（${shortCount}）`} checked={shortOnly} onChange={e=>setShortOnly(e.target.checked)}/></>}
      activeFilterCount={shortOnly||sort!=="SHORT"?Number(shortOnly)+Number(sort!=="SHORT"):0}
      resultSummary={`共 ${rows.length} 個品號${shown.length!==rows.length?`（顯示 ${shown.length} 個）`:""}`}/>
      :    <div className="cy-restock-tools">
      <SearchInput value={filter} placeholder="篩選品號或品名" aria-label="篩選品號或品名" onChange={setFilter} />
      <label>排序 <select className="cy-op-input" value={sort} onChange={e => setSort(e.target.value as Sort)}>
        {SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
      <div className="cy-restock-checks"><CheckField label={`只看庫存不足（${shortCount}）`} checked={shortOnly} onChange={e => setShortOnly(e.target.checked)} />
      <span className="cy-restock-daily-toggle"><CheckField label="顯示每日明細" checked={daily} onChange={e=>onDailyChange(e.target.checked)}/></span>
      </div>
      <span className="cy-restock-count">共 {rows.length} 個品號{shown.length !== rows.length ? `（顯示 ${shown.length} 個）` : ""}</span>
    </div>}
    {compact ? <CompactTable label="進貨輔助結果" empty="沒有符合篩選條件的品號。" columns={[{key:"item",label:"品號／品名"},{key:"sold",label:"銷貨",width:40,align:"right"},{key:"returned",label:"銷退",width:38,align:"right"},{key:"net",label:"淨銷",width:40,align:"right"},{key:"stock",label:"庫存",width:50,align:"right"},...(canOrdering?[{key:"ops",label:"操作",width:36,align:"center" as const}]:[])]}
      rows={shown.map((row, index) => ({key:rowKey(row),label:row.itemCode,tone:row.short?"warning" as const:undefined,cells:{item:<>{codeCell(row, index > 0 && shown[index - 1].itemCode === row.itemCode)}<div>{row.itemName+(row.unit?`（${row.unit}）`:"")}</div></>,sold:blankZero(Number(row.sold)),returned:<span className="cy-restock-returned">{blankZero(Number(row.returned))}</span>,net:<strong>{blankZero(row.net)}</strong>,stock:stockCell(row),ops:addAction(row)}}))}/> :
    <div className="cy-restock-scroller" role="region" aria-label="進貨輔助結果" tabIndex={0}>
      <table className="cy-restock-table" data-daily={daily || undefined}>
        <thead>
          <tr>
            <th rowSpan={daily?2:1} className="cy-restock-item">品號／品名</th>
            <th rowSpan={daily?2:1} className="cy-restock-unit">單位</th>
            {daily && days.map((day, i) => <th key={day} colSpan={2} className={dayClass(day, i)}>
              {day.slice(5).replace("-", "/")}<small>（{WEEKDAYS[weekday(day)]}）</small></th>)}
            <th rowSpan={daily?2:1} className="cy-restock-total is-break">銷貨</th><th rowSpan={daily?2:1} className="cy-restock-total">銷退</th>
            <th rowSpan={daily?2:1} className="cy-restock-total is-break">淨銷</th><th rowSpan={daily?2:1} className="cy-restock-total is-break">庫存</th>{canOrdering?<th rowSpan={daily?2:1} className="cy-restock-action" style={{width:rowActionsWidth(1)}}>操作</th>:null}
          </tr>
          {daily && <tr>{days.map((day, i) => [<th key={day + "s"} className={dayClass(day, i) + " cy-restock-sub"}>銷</th>,
            <th key={day + "r"} className={dayClass(day, i, true) + " cy-restock-sub"}>退</th>])}</tr>}
        </thead>
        <tbody>{shown.map((row, index) => {
          const byDay = new Map(row.days.map(d => [d.date, d]));
          // The 2nd and later rows of one 品號 (another 單位) repeat its code in muted text.
          const repeat = index > 0 && shown[index - 1].itemCode === row.itemCode;
          return <tr key={rowKey(row)} className={[row.short ? "is-short" : "", repeat ? "is-repeat" : ""].filter(Boolean).join(" ") || undefined}>
            <th scope="row" data-priority="title" className="cy-restock-item" title={`${row.itemCode} ${row.itemName}${row.unit ? `（${row.unit}）` : ""}`}>
              <span className="cy-restock-item-line">
                {codeCell(row, repeat)}
                <span>{row.itemName}{row.unit ? <span className="cy-restock-unit-inline">（{row.unit}）</span> : null}</span>
              </span>
            </th>
            <td className="cy-restock-unit">{row.unit}</td>
            {daily && days.map((day, i) => {
              const d = byDay.get(day);
              return [
                <td key={day + "s"} className={dayClass(day, i)} title={giftNote(d?.soldGift)}>{blankZero(Number(d?.sold ?? 0))}</td>,
                <td key={day + "r"} className={dayClass(day, i, true) + " cy-restock-returned"} title={giftNote(d?.returnedGift)}>{blankZero(Number(d?.returned ?? 0))}</td>,
              ];
            })}
            <td data-label="銷貨" className="cy-restock-total is-break" title={giftNote(row.soldGift)}>{blankZero(Number(row.sold))}</td>
            <td data-label="銷退" className="cy-restock-total cy-restock-returned" title={giftNote(row.returnedGift)}>{blankZero(Number(row.returned))}</td>
            <td data-label="淨銷" className="cy-restock-total is-break cy-restock-strong">{blankZero(row.net)}</td>
            <td data-label="庫存" className="cy-restock-total is-break cy-restock-strong" title={row.stockValue === null ? row.stockNote || "未查到庫存" : row.short ? "庫存不足：庫存不到期間淨銷，或已無庫存" : undefined}>
              {stockCell(row)}</td>
            {canOrdering?<td data-label="操作" data-priority="wide" className="cy-restock-action">{addAction(row)}</td>:null}
          </tr>;
        })}</tbody>
      </table>
    </div>}
    {!compact && shown.length === 0 && <p className="cy-erp-search-hint">沒有符合篩選條件的品號。</p>}
    {opened && <ErpItemDialog key={opened} itemCode={opened} onClose={() => setOpened(null)} />}
    {addRow&&<AddToOrdering row={addRow} onClose={()=>setAddRow(null)} onAdded={text=>{onAdded(text);setAddRow(null)}}/>}
  </>;
}
/**
 * A day's columns: alternate days shaded the same all through (user 2026-10-27: no weekend tint),
 * a line before each day and a faint dashed line between its 銷 and 退.
 */
const dayClass = (_day: string, index: number, second = false) =>
  ["cy-restock-day", second ? "is-second" : "is-first", index % 2 ? "is-alt" : ""].filter(Boolean).join(" ");

/**
 * 進貨輔助 (user 2026-10-20, a simple first version): pick a 單據日期 range (both ends), CY Web asks
 * the ERP Agent for every customer's 銷貨單 and 銷退單 in it, summed per 品號 and day (贈品 included,
 * user 2026-10-21), and each 品號's 庫存數量, shown in one table: filtered, sorted, 庫存不足 marked,
 * and a 品號 opens its ERP data in a window (with ERP 商品查詢).
 */
/** Restock search and results live together inside the Ordering drawer; query owner persists outside the drawer. */
export function RestockAssist({ job, canQueryItem, canOrdering }: { job: ErpJob; canQueryItem: boolean; canOrdering: boolean }) {
  const compact=useCompactLayout();
  const [daily,setDaily]=useState(()=>{try{return localStorage.getItem("cy-restock-daily")==="true"}catch{return false}});
  const [addedMessage,setAddedMessage,,addedTone]=useFeedbackMessage<string|null>(null);
  useEffect(()=>setAddedMessage(null),[job.result?.id]);
  function changeDaily(value:boolean){setDaily(value);try{localStorage.setItem("cy-restock-daily",String(value))}catch{/* Preference storage may be unavailable. */}}
  const previous=job.result?.queryType==="RESTOCK"?job.result:null;
  const [dateFrom,setDateFrom]=useState(previous?.dateFrom??"");
  const [dateTo,setDateTo]=useState(previous?.dateTo??"");
  const { result, busy, submitting, setError } = job;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('.cy-date-input input')).some(input => input.validity.customError)) {
      setError("請選擇完整且有效的單據日期。"); return;
    }
    let range;
    try { range = resolveRestockRange(dateFrom || null, dateTo || null, ERP_RESTOCK_MAX_DAYS); }
    catch (err) { setError(err instanceof HistoryRangeError ? err.message : "單據日期範圍無效"); return; }
    void job.start({ queryType: "RESTOCK", dateFrom: range.from, dateTo: range.to });
  }
  const mine = result?.queryType === "RESTOCK" ? result : null;
  return <>
    <div className="cy-restock-content">
    <div className="cy-op-panel cy-erp-query-box">
      <form role="search" className="cy-erp-form" onKeyDown={enterAdvancesFields} onSubmit={submit} noValidate>
        <div className="cy-erp-history-options">
          <Field label="起日" size="s" required><DateInput className="cy-op-input" density="regular" max={taipeiToday()} value={dateFrom} disabled={busy} onChange={setDateFrom}/></Field>
          <Field label="迄日" size="s" required><DateInput className="cy-op-input" density="regular" max={taipeiToday()} value={dateTo} disabled={busy} onChange={setDateTo}/></Field>
          <p>起訖都要填，最多 {ERP_RESTOCK_MAX_DAYS} 天。會查這段期間所有客戶的銷貨單與銷退單，依品號、日期加總（含贈品），再查各品號目前庫存。品號可點開查看 ERP 資料。</p>
        </div>
        <div><button className="cy-op-button primary" type="submit" disabled={busy} aria-busy={submitting || busy || undefined}>查詢</button></div>
      </form>
    </div>
    {submitting && !mine ? <Loading /> : mine && <div className="cy-op-panel cy-erp-results" aria-live="polite">
      <ErpJobStatus result={mine} />
      {showsData(mine) && mine.dateFrom && mine.dateTo && <>
        {mine.truncated && <p className="cy-notice cy-notice-warning">品號超過 {mine.restock.length} 個，只列出前 {mine.restock.length} 個，請縮短日期範圍。</p>}
        <RestockTable key={mine.id} from={mine.dateFrom} to={mine.dateTo} items={mine.restock} canQueryItem={canQueryItem} canOrdering={canOrdering} daily={daily&&!compact} onDailyChange={changeDaily} onAdded={setAddedMessage} />
      </>}
    </div>}
    </div>
    {addedMessage && <div className="cy-restock-feedback"><FeedbackBanner message={addedMessage} tone={addedTone}/></div>}
  </>;
}

function AddToOrdering({row,onClose,onAdded}:{row:Row;onClose:()=>void;onAdded:(text:string)=>void}){
 const formId=useId();
 const [sources,setSources]=useState<OrderingSource[]>([]),[sourceId,setSourceId]=useState(0),[orderId,setOrderId]=useState(0),[drafts,setDrafts]=useState<OrderingListRow[]>([]);
 const [qty,setQty]=useState(String(Math.max(0,row.net))),[unit,setUnit]=useState(row.unit??""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [section,setSection]=useState<OrderingSection>("");
 // Last source remains the initial selection; draft dots and member vendor order stay in the source tags.
 const [draftSourceIds,setDraftSourceIds]=useState<number[]>([]),[vendorOrder,setVendorOrder]=useState<number[]>([]);
 // Which drafts already hold this 品號 is looked up only here, for the one item being added (user 2026-11-03).
 const [holding,setHolding]=useState<{drafts:string[];pending:string[]}>({drafts:[],pending:[]});
 const [duplicate,setDuplicate]=useState<{order:OrderingOrder;line:OrderingOrder["lines"][number]}|null>(null);
 const regular=sources.find(s=>s.id===sourceId)?.kind==="CN_REGULAR";
 useEffect(()=>{let valid=true;void Promise.all([
  apiRequest<OrderingSource[]>("/api/business/ordering/sources"),
  apiRequest<{source_id:number}|null>("/api/business/ordering/last-source?itemCode="+encodeURIComponent(row.itemCode)),
  apiRequest<OrderingListRow[]>("/api/business/ordering/orders?status=DRAFT").catch(()=>[]),
  apiRequest<number[]>("/api/business/ordering/preferences/vendors").catch(()=>[]),
  apiRequest<DraftHit[]>("/api/business/ordering/draft-items?itemCodes="+encodeURIComponent(row.itemCode)).catch(()=>[]),
 ]).then(([s,last,allDrafts,order,hits])=>{if(valid){
  setHolding(holdingLines(hits));
  const lastId=s.some(x=>x.id===last?.source_id&&x.isActive)?last!.source_id:0;
  setSources(s.filter(x=>x.isActive));setSourceId(lastId);
  setDraftSourceIds([...new Set(allDrafts.map(x=>x.sourceId))]);setVendorOrder(order);
 }}).catch(e=>{if(valid)setError(e instanceof Error?e.message:"無法讀取叫貨來源")});return()=>{valid=false}},[row.itemCode]);
 useEffect(()=>{setDrafts([]);setOrderId(0);if(!sourceId)return;let valid=true;void apiRequest<OrderingListRow[]>("/api/business/ordering/orders?sourceId="+sourceId+"&status=DRAFT").then(xs=>{if(valid){setDrafts(xs);const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);setOrderId(pickDraft(xs.map(x=>({id:x.id,plannedSendDate:x.plannedSendDate,createdAt:x.createdAt})),today)?.id??0)}}).catch(e=>{if(valid)setError(e instanceof Error?e.message:"無法讀取草稿")});return()=>{valid=false}},[sourceId]);
 async function saveLine(current:OrderingOrder,lineId?:number){
  const existing=lineId?current.lines.find(l=>l.id===lineId):undefined;
  const quantityText=existing?String(Number(existing.quantity??0)+Number(qty)):qty;
  await apiRequest("/api/business/ordering/orders/"+current.id+"/lines",{method:"POST",json:{expectedVersion:current.version,operation:"save",lineId,line:{...(regular?{section}:{}),itemCode:row.itemCode,itemName:row.itemName,unit:unit.trim(),quantityText,sortOrder:existing?existing.sortOrder:Date.now()},final:true}});
  await apiRequest("/api/business/ordering/last-source",{method:"POST",json:{sourceId,itemCode:row.itemCode}}).catch(()=>{});
  const source=sources.find(s=>s.id===sourceId);
  onAdded("已加入 "+(source?.name??"叫貨")+" "+(current.plannedSendDate?current.plannedSendDate.slice(5).replace("-","/"):"未定日期")+" 草稿");
 }
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!sourceId){setError("請選擇來源。");return}if(!qty.trim()||Number(qty)<=0||(regular&&!section))return;
  setBusy(true);setError("");try{
   const ROOT="/api/business/ordering";
   const current=orderId?await apiRequest<OrderingOrder>(ROOT+"/orders/"+orderId):await apiRequest<OrderingOrder>(ROOT+"/orders",{method:"POST",json:{sourceId}});
   const existing=current.lines.find(l=>l.itemCode===row.itemCode&&l.unit.trim()===unit.trim()&&(!regular||l.section===section)&&!l.closedAs);
   if(existing){setDuplicate({order:current,line:existing});return}
   await saveLine(current);
  }catch(err){setError(err instanceof Error?err.message:"加入失敗")}finally{setBusy(false)}
 }
 async function chooseDuplicate(joinExisting:boolean){
  if(!duplicate)return;
  const {order,line}=duplicate;
  setDuplicate(null);setBusy(true);setError("");
  try{await saveLine(order,joinExisting?line.id:undefined)}
  catch(err){setError(err instanceof Error?err.message:"加入失敗")}
  finally{setBusy(false)}
 }
 return <><Dialog open={!duplicate} size="medium" className="cy-restock-add-dialog" title={"加入叫貨單："+row.itemName} dismissible={false} onClose={onClose}
 footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={onClose}>取消</button><button type="submit" form={formId} className="cy-op-button primary" disabled={busy}>加入</button></div>}>
 {error?<p role="alert">{error}</p>:null}
 <form id={formId} onKeyDown={enterAdvancesFields} onSubmit={e=>void submit(e)}>
    <FormSection>
 {holding.drafts.length||holding.pending.length?<div className="cy-restock-in-drafts">
  {holding.pending.length?<p><strong>未到貨</strong>{holding.pending.join("；")}</p>:null}
  {holding.drafts.length?<p><strong>已在草稿</strong>{holding.drafts.join("；")}</p>:null}
 </div>:null}
 <div className="cy-f cy-f-l" role="group" aria-label="來源"><span className="cy-f-label">來源<span className="cy-field-required" aria-hidden="true">＊</span></span>
  <OrderingSourceChips sources={sources} value={sourceId} onChange={setSourceId} draftSourceIds={draftSourceIds} vendorOrder={vendorOrder}/></div>
 {regular?<Field label="區段" size="m" required><select className="cy-op-input" value={section} onChange={e=>setSection(e.target.value as OrderingSection)}><option value="">請選擇</option>{CN_REGULAR_SECTIONS.map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>:null}
 <Field label="草稿" size="m"><select className="cy-op-input" value={orderId} onChange={e=>setOrderId(Number(e.target.value))}><option value={0}>＋ 新草稿</option>{drafts.map(x=><option key={x.id} value={x.id}>{x.plannedSendDate??"未排日期"}（#{x.id}）</option>)}</select></Field>
 <Field label="數量" size="s" required><input className="cy-op-input" type="number" min=".0001" step="any" value={qty} onChange={e=>setQty(e.target.value)}/></Field>
  <Field label="單位" size="s"><input className="cy-op-input" maxLength={10} value={unit} onChange={e=>setUnit(e.target.value)}/></Field>
 
    </FormSection>
  </form></Dialog>
  {duplicate?<Dialog open size="small" title="已有同品號品項" dismissible={false} onClose={()=>setDuplicate(null)}
   footer={<div className="cy-dialog-action-row">
    <button type="button" className="cy-op-button" onClick={()=>setDuplicate(null)}>取消</button>
    <button type="button" className="cy-op-button primary" onClick={()=>void chooseDuplicate(true)}>加到既有列</button>
   </div>}>
   <p>{draftText({sourceName:duplicate.order.sourceName,plannedSendDate:duplicate.order.plannedSendDate,quantityText:duplicate.line.quantityText,unit:duplicate.line.unit})}，請選擇加入方式。</p>
  </Dialog>:null}</>;
}
