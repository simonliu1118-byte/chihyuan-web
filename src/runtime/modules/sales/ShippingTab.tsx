import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { BATCH_ACTIONS, invoiceLabel, SALES_ORDER_STEPS, salesOrderActions, statusColor, type SalesOrderAction, type SalesOrderBatchAction, type SalesOrderDesk, type SalesOrderDetail, type SalesOrderStatus, type SalesOrderSummary } from "../../../../shared/sales-work-order";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { RowActions, rowActionsWidth } from "../../../ui/actions/RowActions";
import { CompactTable } from "../../../ui/data/CompactTable";
import { FilterMenu, NO_PERIOD } from "../../../ui/data/FilterMenu";
import { ListTable } from "../../../ui/data/ListTable";
import { ListTools } from "../../../ui/data/ListTools";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDate } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { SegmentedControl } from "../../../ui/primitives/SegmentedControl";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { actOnSalesOrder, batchSalesOrders, loadSalesOrder, loadSalesOrderDesk, type SalesOrderActionInput } from "../../api/sales-order-client";
import { CustomerName } from "../customer/CustomerName";
import { errorText } from "../finance/finance-events";
import { ErpNumberDialog } from "./ErpNumberDialog";
import { OrderDetail } from "./OrderDetail";
import { OrderStatusChip, OrderWait, useNow } from "./OrderProgress";
import { useReading } from "./useReading";

type Segment = "waiting" | "problem" | "printing" | "picking" | "ready";
const SEGMENTS: readonly { key: Segment; label: string; color: string; statuses: readonly SalesOrderStatus[]; batch: readonly SalesOrderBatchAction[] }[] = [
  { key: "waiting", label: "待輸入", color: SALES_ORDER_STEPS[1].color, statuses: ["waiting"], batch: [] },
  { key: "problem", label: "待處理", color: statusColor("problem")!, statuses: ["problem", "price_fix", "cancelling"], batch: [] },
  { key: "printing", label: "待列印", color: SALES_ORDER_STEPS[3].color, statuses: ["printing"], batch: ["printed"] },
  { key: "picking", label: "撿貨中", color: SALES_ORDER_STEPS[4].color, statuses: ["picking"], batch: ["sent", "ready"] },
  { key: "ready", label: "可出貨", color: SALES_ORDER_STEPS[5].color, statuses: ["ready"], batch: ["shipped"] },
];
const BATCH_ICONS = { printed: Icons.print, sent: Icons.send, ready: Icons.box, shipped: Icons.truck };
const DESK = { memberId: -1, admin: false, orders: false, shipping: true };
const taipeiDate = (at: string) => new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(0, 10);
const reason = (row: SalesOrderSummary) => row.status === "cancelling" ? "在 ERP 作廢：" + row.cancelReason
  : [row.status === "price_fix" ? "在 ERP 改單價：" + row.priceRequests.map(request => `${request.itemCode} $${request.from.toLocaleString("en-US")} → $${request.to.toLocaleString("en-US")}`).join("、") : "", row.problemText].filter(Boolean).join("\n");

/** 內勤的出貨作業（使用者 2026-12-30）：依階段分段，可以一次勾選多張。 */
export function ShippingTab({ start }: { start: "waiting" | "problem" | null }) {
  const compact = useCompactLayout(), now = useNow(), { confirm, confirmationDialog } = useConfirmation();
  const [desk, setDesk] = useState<SalesOrderDesk | null>(null), [segment, setSegment] = useState<Segment | null>(start), [q, setQ] = useState(""), [owners, setOwners] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set()), [busy, setBusy] = useState(false), [numbering, setNumbering] = useState<number | null>(null), [detail, setDetail] = useState<SalesOrderDetail | null>(null);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const load = useCallback(async () => {
    try { const next = await loadSalesOrderDesk(); setDesk(next); setSegment(old => old ?? SEGMENTS.find(item => next.rows.some(row => item.statuses.includes(row.status)))?.key ?? "waiting"); }
    catch (error) { reportError(errorText(error)); }
  }, [reportError]);
  useEffect(() => { void load(); }, [load]);
  const apply = (next: SalesOrderDetail) => {
    setDesk(old => old && { ...old, rows: old.rows.map(row => row.id === next.id ? next : row) });
    setDetail(old => old?.id === next.id ? next : old);
  };
  useReading((desk?.rows ?? []).filter(row => row.reading).map(row => row.id), next => { if (!next.reading) apply(next); });
  const found = useMemo(() => {
    const word = q.trim().toLowerCase();
    return (desk?.rows ?? []).filter(row => (!owners.length || owners.includes(String(row.ownerId))) && (!period.from || taipeiDate(row.createdAt) >= period.from) && (!period.to || taipeiDate(row.createdAt) <= period.to)
      && (!word || [row.customerNo, row.customerName, row.erpNo ?? "", row.ownerName].some(value => value.toLowerCase().includes(word))));
  }, [desk, q, owners, period]);
  if (!desk || !segment) return <section className="cy-op-panel cy-finance-panel"><FeedbackBanner message={message} tone={tone} />{message ? null : <Loading />}</section>;
  const current = SEGMENTS.find(item => item.key === segment)!, rows = found.filter(row => current.statuses.includes(row.status)), chosen = rows.filter(row => picked.has(row.id));
  const ownerOptions = [...new Map(desk.rows.map(row => [String(row.ownerId), row.ownerName]))].map(([value, label]) => ({ value, label }));

  async function run(work: () => Promise<void>) {
    setBusy(true); setMessage(null);
    try { await work(); return true; } catch (error) { reportError(errorText(error)); void load(); return false; } finally { setBusy(false); }
  }
  const act = (row: SalesOrderSummary, action: SalesOrderAction, extra?: SalesOrderActionInput) => run(async () => { apply(await actOnSalesOrder(row.id, row.revision, action, extra)); });
  const batch = (action: SalesOrderBatchAction, targets: readonly SalesOrderSummary[]) => run(async () => {
    const result = await batchSalesOrders(action, targets.map(row => ({ id: row.id, revision: row.revision })));
    setPicked(new Set()); await load();
    const text = `${BATCH_ACTIONS[action].label} ${result.done} 張`;
    if (result.skipped) reportError(`${text}；${result.skipped} 張剛被更新過，請重新確認`); else setMessage(text);
  });
  const view = (row: SalesOrderSummary) => run(async () => setDetail(await loadSalesOrder(row.id)));
  const reread = async (row: SalesOrderSummary) => { if (await confirm({ title: "重新讀取", description: `從 ERP 重新讀取 ${row.erpNo}？`, confirmLabel: "重新讀取" })) void act(row, "reread"); };
  const voided = async (row: SalesOrderSummary) => { if (await confirm({ title: "已作廢", description: `確定 ${row.erpNo} 已在 ERP 作廢？`, confirmLabel: "已作廢", confirmTone: "danger" })) void act(row, "voided"); };
  const operations = (row: SalesOrderSummary) => {
    const can = salesOrderActions({ ...row, createdById: -2, hasContent: true }, DESK), name = `${row.customerName} ${row.erpNo ?? ""}`.trim();
    const icon = (key: string, glyph: ReactNode, label: string, onClick: () => void, danger = false) => <IconButton key={key} variant="table" icon={glyph} label={`${label} ${name}`} tooltip={label} tone={danger ? "danger" : undefined} disabled={busy} onClick={onClick} />;
    return <RowActions>{icon("view", Icons.eye, "查看", () => void view(row))}
      {segment === "problem" && can.has("reread") ? icon("reread", Icons.refresh, "重新讀取", () => void reread(row)) : null}
      {can.has("acceptErp") ? icon("accept", Icons.check, "以 ERP 為準", () => void act(row, "acceptErp")) : null}
      {can.has("erpNo") ? icon("number", Icons.edit, "填銷貨單號", () => setNumbering(row.id)) : null}
      {can.has("voided") ? icon("voided", Icons.cancel, "已作廢", () => void voided(row), true) : null}
      {segment === "picking" || segment === "ready" ? icon("undo", Icons.undo, segment === "ready" ? "退回撿貨中" : "退回待列印", () => void act(row, "undo")) : null}
      {current.batch.map(action => icon(action, BATCH_ICONS[action], BATCH_ACTIONS[action].label, () => void batch(action, [row])))}</RowActions>;
  };
  const buttons = 1 + (segment === "problem" ? 3 : segment === "waiting" ? 1 : 0) + (segment === "picking" || segment === "ready" ? 1 : 0) + current.batch.length;
  const ticks = current.batch.length > 0, all = rows.length > 0 && chosen.length === rows.length;
  const tick = (row: SalesOrderSummary) => <input type="checkbox" aria-label={"勾選 " + row.customerName} checked={picked.has(row.id)} disabled={busy} onChange={() => setPicked(old => { const next = new Set(old); if (!next.delete(row.id)) next.add(row.id); return next; })} />;
  const tickAll = <input type="checkbox" aria-label="全選" checked={all} disabled={busy || !rows.length} onChange={() => setPicked(all ? new Set() : new Set(rows.map(row => row.id)))} />;
  const customer = (row: SalesOrderSummary) => <><CustomerName name={row.customerName} />{row.stockShort ? <> <StatusChip tone="warning">庫存不足</StatusChip></> : null}</>;
  const invoice = (row: SalesOrderSummary) => <>{invoiceLabel(row.invoiceKind)}{row.hidePrice ? <> <StatusChip tone="info">不顯示價格</StatusChip></> : null}</>;
  const wait = (row: SalesOrderSummary) => row.reading ? "讀取中" : <OrderWait order={row} clock={desk.clock} now={now} />;
  const date = (row: SalesOrderSummary) => row.erpDate || row.documentDate ? formatDate(row.erpDate || row.documentDate!) : "輸入當天";
  const products = (row: SalesOrderSummary) => row.lineCount > 1 ? `${row.firstItem} 等 ${row.lineCount} 項` : row.firstItem;
  const number = (row: SalesOrderSummary) => row.erpNo ?? "—";
  type Column = { label: string; width?: number; align?: "center" | "right"; wrap?: boolean; cell: (row: SalesOrderSummary) => ReactNode };
  const waitColumn: Column = { label: "等待", width: 84, align: "right", cell: wait }, owner: Column = { label: "業務", width: 84, cell: row => row.ownerName }, note: Column = { label: "備註", width: 200, wrap: true, cell: row => row.note || "—" };
  const customerColumn: Column = { label: "客戶", wrap: true, cell: customer }, invoiceColumn: Column = { label: "發票", width: 140, cell: invoice };
  const columns: Column[] = segment === "waiting" ? [{ label: "送出日期", width: 92, cell: row => formatDate(taipeiDate(row.createdAt)) }, { label: "客戶編號", width: 84, cell: row => row.customerNo }, customerColumn, owner, { label: "商品", width: 230, wrap: true, cell: products }, { label: "單據日期", width: 92, cell: date }, invoiceColumn, note, waitColumn]
    : segment === "problem" ? [{ label: "狀態", width: 76, align: "center", cell: row => <OrderStatusChip status={row.status} /> }, { label: "銷貨單號", width: 136, cell: number }, { ...customerColumn, width: 200 }, owner, { label: "要處理的事", wrap: true, cell: row => <span className="cy-finance-body">{reason(row)}</span> }, waitColumn]
    : [{ label: "銷貨單號", width: 136, cell: number }, { label: "單據日期", width: 92, cell: date }, customerColumn, owner, { label: "合計", width: 92, align: "right", cell: row => row.total ? erpMoney(row.total) : "—" }, invoiceColumn, note, waitColumn];
  const empty = `沒有${current.label}的工單。`;
  return <section className="cy-op-panel cy-finance-panel">
    <FeedbackBanner message={message} tone={tone} />
    <ListTools wide count={rows.length} search={{ value: q, onChange: setQ, label: "搜尋出貨作業", placeholder: "客戶、銷貨單號、業務" }}>
      <FilterMenu value={owners} onChange={setOwners} period={{ value: period, onChange: setPeriod }} sections={[{ key: "owner", label: "業務", groups: [{ key: "all", options: ownerOptions }] }]} />
    </ListTools>
    <div className="cy-finance-bar cy-order-desk-bar"><SegmentedControl compact={compact} label="階段" value={segment} onChange={next => { setSegment(next); setPicked(new Set()); setMessage(null); }}
      options={SEGMENTS.map(item => ({ value: item.key, label: <><i className="cy-step-dot" style={{ background: item.color }} aria-hidden="true" />{item.label} {found.filter(row => item.statuses.includes(row.status)).length}</> }))} />
      {ticks ? <div className="cy-order-desk-batch"><span>已勾選 {chosen.length} 張</span>{current.batch.map((action, index) => <button key={action} type="button" className={"cy-op-button" + (index === current.batch.length - 1 ? " primary" : "")} disabled={busy || !chosen.length} onClick={() => void batch(action, chosen)}>{BATCH_ACTIONS[action].label}</button>)}</div> : null}</div>
    {compact ? <CompactTable label={current.label} empty={empty} columns={[...(ticks ? [{ key: "tick", label: "勾選", head: tickAll, width: 32, align: "center" as const }] : []), { key: "customer", label: "客戶／銷貨單號" }, { key: "wait", label: "等待", width: 66, align: "right" }]}
      rows={rows.map(row => ({ key: row.id, label: row.customerName, cells: { tick: tick(row), wait: wait(row), customer: <>{customer(row)}<small className="cy-finance-sub">{row.erpNo ?? products(row)}</small></> },
        actions: <>{segment === "problem" ? <><OrderStatusChip status={row.status} /><span className="cy-order-reason">{reason(row)}</span></> : <span className="cy-ct-step">{invoice(row)}</span>}{operations(row)}</>,
        details: [{ label: "合計", value: row.total ? erpMoney(row.total) : "" }, { label: "業務", value: row.ownerName }, { label: "日期", value: date(row) }, { label: "發票", value: invoice(row) }, { label: "備註", value: row.note, wide: true }] }))} />
      : <ListTable label={current.label} className="cy-finance-bills" minWidth={1000} widths={[...(ticks ? [36] : []), ...columns.map(column => column.width), rowActionsWidth(buttons)]}
        heads={[...(ticks ? [{ key: "tick", label: tickAll, ariaLabel: "勾選", align: "center" as const }] : []), ...columns.map(column => ({ key: column.label, label: column.label, align: column.align })), { key: "ops", label: "操作", align: "center" as const }]}>
        <tbody>{rows.map(row => <tr key={row.id}>{ticks ? <td className="is-center">{tick(row)}</td> : null}{columns.map(column => <td key={column.label} className={column.align === "right" ? "cy-num" : column.align === "center" ? "is-center" : column.wrap ? "is-wrap" : undefined}>{column.cell(row)}</td>)}<td>{operations(row)}</td></tr>)}
          {rows.length ? null : <tr><td colSpan={columns.length + 1 + (ticks ? 1 : 0)}>{empty}</td></tr>}</tbody></ListTable>}
    {numbering !== null ? <ErpNumberDialog id={numbering} onClose={() => setNumbering(null)} onSaved={next => { setNumbering(null); apply(next); }} /> : null}
    {detail ? <Dialog open size="large" title="銷售工單" onClose={() => setDetail(null)}><OrderDetail order={detail} busy={busy} onReplace={apply} onAct={(action, extra) => act(detail, action, extra)} /></Dialog> : null}
    {confirmationDialog}
  </section>;
}
