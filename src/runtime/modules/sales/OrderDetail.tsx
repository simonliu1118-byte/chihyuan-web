import { useState } from "react";
import { erpNumber } from "../../../../shared/erp-sales-links";
import { BATCH_ACTIONS, formatWork, invoiceLabel, SALES_ORDER_STATUS_LABELS, workMinutes, type SalesOrderAction, type SalesOrderDetail } from "../../../../shared/sales-work-order";
import { ErpMenu, RecordActions, RecordMeta } from "../../../ui/actions/RecordActions";
import { ListTable } from "../../../ui/data/ListTable";
import { RecordSheet, type SheetRow } from "../../../ui/forms/RecordSheet";
import { formatDate } from "../../../ui/foundation/format";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { useFormPrompt } from "../../../ui/overlays/useFormPrompt";
import type { SalesOrderActionInput } from "../../api/sales-order-client";
import { CustomerName } from "../customer/CustomerName";
import { ErpNumberDialog } from "./ErpNumberDialog";
import { OrderLines } from "./OrderLines";
import { dateTime, OrderProgress, OrderStatusChip, useNow } from "./OrderProgress";

const UNDO: Partial<Record<SalesOrderDetail["status"], string>> = { picking: "退回待列印", ready: "退回撿貨中", sent: "取消已寄出", shipped: "取消已出貨", cancelling: "不取消了" };

/** 一張工單；「工單」頁右側與「出貨作業」的查看視窗共用。能按什麼由後端回的 actions 決定。 */
export function OrderDetail({ order, busy, onAct, onEdit, onReplace }: {
  order: SalesOrderDetail; busy: boolean; onAct: (action: SalesOrderAction, extra?: SalesOrderActionInput) => Promise<boolean>; onEdit?: () => void; /** 填完單號換成新的內容。 */ onReplace: (order: SalesOrderDetail) => void;
}) {
  const now = useNow(), can = new Set(order.actions), { confirm, confirmationDialog } = useConfirmation(), { ask, promptDialog } = useFormPrompt();
  const [prices, setPrices] = useState<string[] | null>(null), [history, setHistory] = useState(false), [numbering, setNumbering] = useState(false);
  useUnsavedChangesGuard({ active: prices !== null, blocked: busy });
  const { erp } = order;
  async function cancel() {
    const answer = await ask({ title: "取消訂單", description: order.erpNo ? `內勤在 ERP 作廢 ${order.erpNo} 後才會結案。` : undefined, fields: [{ name: "reason", label: "取消原因", required: true, multiline: true }], confirmLabel: "取消訂單", cancelLabel: "返回", confirmTone: "danger", size: "mini" });
    if (answer) void onAct("cancel", { reason: answer.reason });
  }
  async function sendPrices() {
    if (!prices || !erp) return;
    const changed = prices.flatMap((value, line) => value.trim() && Number(value) !== erpNumber(erp.lines[line]!.unitPrice) ? [{ line, price: Number(value) }] : []);
    if (await onAct("requestPrice", { prices: changed })) setPrices(null);
  }
  const reread = async () => { if (await confirm({ title: "重新讀取", description: `從 ERP 重新讀取 ${order.erpNo}？`, confirmLabel: "重新讀取" })) void onAct("reread"); };
  const voided = async () => { if (await confirm({ title: "已作廢", description: `確定 ${order.erpNo} 已在 ERP 作廢？`, confirmLabel: "已作廢", confirmTone: "danger" })) void onAct("voided"); };
  const button = (action: SalesOrderAction, label: string, onClick: () => void, className = "") => can.has(action) ? <button key={action} type="button" className={("cy-op-button " + className).trim()} disabled={busy} onClick={onClick}>{label}</button> : null;
  const direct = (action: SalesOrderAction, label: string, className = "") => button(action, label, () => void onAct(action), className);
  const actions = prices ? <RecordActions><button type="button" className="cy-op-button" disabled={busy} onClick={() => setPrices(null)}>取消</button>
    <button type="button" className="cy-op-button primary" disabled={busy} onClick={() => void sendPrices()}>送出改價</button></RecordActions>
    : <RecordActions erp={can.has("reread") || order.reading ? <ErpMenu busy={order.reading} disabled={busy} items={[{ label: "重新讀取", onClick: () => void reread() }]} /> : null}
      danger={button("cancel", "取消訂單", () => void cancel(), "danger")}>
      {can.has("edit") && onEdit ? <button type="button" className="cy-op-button" disabled={busy} onClick={onEdit}>修改</button> : null}
      {direct("undo", UNDO[order.status] ?? "回上一步")}{direct("withdrawPrice", "不改價了")}
      {button("requestPrice", "價格不對", () => setPrices(erp!.lines.map(line => String(erpNumber(line.unitPrice)))))}
      {direct("confirm", "確認價格", "primary")}
      {button("erpNo", order.erpNo ? "換單號" : "填銷貨單號", () => setNumbering(true), order.status === "waiting" ? "primary" : "")}
      {direct("acceptErp", "以 ERP 為準", "primary")}{button("voided", "已作廢", () => void voided(), "primary")}
      {direct("printed", BATCH_ACTIONS.printed.label, "primary")}{direct("sent", BATCH_ACTIONS.sent.label)}{direct("ready", BATCH_ACTIONS.ready.label, "primary")}{direct("shipped", BATCH_ACTIONS.shipped.label, "primary")}
    </RecordActions>;
  // ERP 帶出的業務人員和負責業務不同時提醒，不擋。
  const other = erp?.salesperson && order.ownerName && !erp.salesperson.includes(order.ownerName) ? erp.salesperson : "";
  const four = "repeat(4,minmax(0,1fr))", rows: SheetRow[] = [
    { columns: four, cells: [{ label: "銷貨單號", view: order.erpNo }, { label: "單據日期", view: order.erpDate ? formatDate(order.erpDate) : order.documentDate ? formatDate(order.documentDate) : order.status === "waiting" ? "輸入當天" : null },
      { label: "負責業務", view: <>{order.ownerName}{other ? <small className="cy-finance-old">ERP：{other}</small> : null}</> }, { label: "付款條件", view: erp?.paymentTerm }] },
    { columns: four, cells: [{ label: "發票", view: invoiceLabel(order.invoiceKind) }, { label: "單據價格", view: order.hidePrice ? "不顯示價格" : "顯示" }, { label: "備註", span: 2, view: order.note }] }];
  const problem = [order.problemText, order.status === "cancelling" || order.status === "voided" ? order.cancelReason && `取消原因：${order.cancelReason}` : "",
    order.status === "price_fix" ? "要改的單價：" + order.priceRequests.map(row => `${row.itemCode} $${row.from.toLocaleString("en-US")} → $${row.to.toLocaleString("en-US")}`).join("、") : ""].filter(Boolean).join("\n");
  return <div className="cy-order-detail">
    <div className="cy-record-header"><h2 className="cy-item-title"><span className="cy-item-title-text">{order.customerNo}｜<CustomerName name={order.customerName} /></span> <OrderStatusChip status={order.status} /></h2>{actions}</div>
    <OrderProgress stages={order.stages} clock={order.clock} now={now} />
    {order.reading ? <p className="cy-order-reading" role="status">正在從 ERP 讀取 {order.erpNo}…</p> : null}
    {problem ? <p className="cy-order-problem">{problem}</p> : null}
    <RecordSheet label="工單" editing={false} mobileColumns={2} rows={rows} />
    {order.lines ? <div className="cy-op-subsection"><h3>明細</h3><OrderLines order={order} prices={prices} onPrice={(line, value) => setPrices(old => old && old.map((row, index) => index === line ? value : row))} /></div>
      : <p>完成超過 10 天，明細請到 ERP 查看{order.erpNo ? ` ${order.erpNo}` : ""}。</p>}
    <RecordMeta historyLabel="查看流程紀錄" onHistory={() => setHistory(true)}>送出：{dateTime(order.createdAt)} · {order.createdByName}</RecordMeta>
    {history ? <Dialog open size="medium" title="流程紀錄" onClose={() => setHistory(false)}><ListTable label="流程紀錄" minWidth={300} widths={[72, 132, undefined, 76]}
      heads={[{ key: "s", label: "狀態", align: "center" }, { key: "at", label: "時間" }, { key: "by", label: "人員" }, { key: "t", label: "停留", align: "right" }]}>
      <tbody>{order.stages.map((stage, index) => { const next = order.stages[index + 1]; return <tr key={index}><td className="is-center">{SALES_ORDER_STATUS_LABELS[stage.s]}</td><td>{dateTime(stage.at)}</td><td>{stage.by ? order.people[stage.by] ?? "—" : "—"}</td>
        <td className="cy-num">{!next && order.finishedAt ? "—" : formatWork(workMinutes(Date.parse(stage.at), next ? Date.parse(next.at) : now, order.clock), order.clock)}</td></tr>; })}</tbody></ListTable></Dialog> : null}
    {numbering ? <ErpNumberDialog id={order.id} onClose={() => setNumbering(false)} onSaved={next => { setNumbering(false); onReplace(next); }} /> : null}
    {confirmationDialog}{promptDialog}
  </div>;
}
