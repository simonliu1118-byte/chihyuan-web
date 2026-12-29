import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { differenceText, PAYMENT_METHODS, paymentMethodLabel, receiptDifference, type DifferenceAs, type PaymentMethod, type ReceiptAction, type ReceiptList, type ReceiptNotice } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { taipeiToday } from "../../../../shared/erp-query-history";
import { IconButton } from "../../../ui/actions/IconButton";
import { RowActions, RowActionSlot, rowActionsWidth } from "../../../ui/actions/RowActions";
import { Icons } from "../../../ui/actions/icons";
import { ListTable } from "../../../ui/data/ListTable";
import { CompactTable } from "../../../ui/data/CompactTable";
import { FilterMenu, NO_PERIOD } from "../../../ui/data/FilterMenu";
import { CycleButton, ListTools } from "../../../ui/data/ListTools";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDate } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { useFormPrompt } from "../../../ui/overlays/useFormPrompt";
import { actOnReceipt, loadReceipts } from "../../api/finance-client";
import { CustomerName } from "../customer/CustomerName";
import { errorText } from "./finance-events";
import { ReceiptDetailDialog } from "./ReceiptDetailDialog";
import { ReceiptBounceDialog } from "./ReceiptBounceDialog";
import { ReceiptFormDialog } from "./ReceiptFormDialog";
import { ReceiptReconcileDialog } from "./ReceiptReconcileDialog";
import { receiptButtons, receiptPrompt, ReceiptStatusChips, receiptTitle, EVENT_LABELS, type ReceiptButton } from "./receipt-actions";

type Scope = "open" | "done" | "all";
const SCOPES: readonly { value: Scope; label: string }[] = [{ value: "open", label: "待處理" }, { value: "done", label: "已完成" }, { value: "all", label: "全部" }];
const HEADS = ["項次", "收款日期", "客戶編號", "客戶名稱", "方式", "金額", "末五碼／支票號碼", "票據到期", "業務", "結帳單號／收款單號", "備註", "狀態", "操作"];
const reference = (row: ReceiptNotice) => row.method === "TRANSFER" ? row.accountTail : [row.checkNo, row.bank, row.branch].filter(Boolean).join(" ");

/** 收款通知（使用者 2026-12-29）：業務告知會計匯款、票據、現金；和 ERP 未收款各自獨立，沖帳不會讓通知消失。 */
export function ReceiptsTab({ canSubmit, canReconcile }: { canSubmit: boolean; canReconcile: boolean }) {
  const compact = useCompactLayout();
  const [list, setList] = useState<ReceiptList | null>(null), [scope, setScope] = useState<Scope>("open"), [period, setPeriod] = useState(NO_PERIOD);
  const [q, setQ] = useState(""), [methods, setMethods] = useState<string[]>([]);
  const [form, setForm] = useState<{ original: ReceiptNotice | null; replaces?: { row: ReceiptNotice; method: PaymentMethod } } | null>(null), [detail, setDetail] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { ask, promptDialog } = useFormPrompt();
  const serial = useRef(0);
  const load = useCallback(async () => {
    const mine = ++serial.current;
    try { const next = await loadReceipts({ scope, ...period }); if (mine === serial.current) setList(next); }
    catch (error) { if (mine === serial.current) { setList(current => current ?? { rows: [], more: false }); reportError(errorText(error)); } }
  }, [scope, period, reportError]);
  useEffect(() => { void load(); return () => { serial.current++; }; }, [load]);
  const today = taipeiToday();
  const rows = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    return (list?.rows ?? []).filter(row => (!methods.length || methods.includes(row.method))
      && (!keyword || [row.customerNo, row.customerName, row.accountTail, row.checkNo, row.billNo, row.receiptNo, String(row.amount), row.createdByName].some(value => value.toLowerCase().includes(keyword))));
  }, [list, q, methods]);
  const [settling, setSettling] = useState<ReceiptNotice | null>(null);
  const [bounced, setBounced] = useState<ReceiptNotice | null>(null);
  async function act(row: ReceiptNotice, action: Exclude<ReceiptAction, "represent" | "close">) {
    if (action === "reconcile") { setSettling(row); return; }
    const answer = await ask(receiptPrompt(row, action));
    if (!answer) return;
    setBusy(true); setMessage(null);
    try { await actOnReceipt(row.id, row.revision, action, answer.note ?? "", action === "difference" ? { differenceAs: answer.differenceAs as DifferenceAs } : undefined); setMessage(`${row.customerName}：${EVENT_LABELS[action]}`); }
    catch (error) { reportError(errorText(error)); }
    finally { setBusy(false); void load(); }
  }
  const run = (row: ReceiptNotice, button: ReceiptButton) => button.action === "edit" ? setForm({ original: row }) : button.action === "settle" ? setBounced(row)
    : button.action === "represent" || button.action === "close" ? undefined : void act(row, button.action);
  const columns = 2 + (canReconcile ? 2 : 0) + (canSubmit ? 1 : 0) + 1;
  const actions = (row: ReceiptNotice) => <RowActions>
    <IconButton variant="table" icon={Icons.eye} label={"查看 " + receiptTitle(row)} onClick={() => setDetail(row.id)} />
    {receiptButtons(row, canSubmit, canReconcile).map((button, index) => button ? <IconButton key={index} variant="table" icon={button.icon} tone={button.danger ? "danger" : undefined} disabled={busy}
      label={`${button.label} ${receiptTitle(row)}`} tooltip={button.label} onClick={() => run(row, button)} /> : compact ? null : <RowActionSlot key={index} />)}
  </RowActions>;
  const due = (row: ReceiptNotice) => row.status === "AWAITING" && !!row.dueDate && row.dueDate <= today;
  // 到期當天或過期還沒兌現（使用者 2026-12-29：整列變紅看不出原因）；整列紅色只留給跳票。
  const gap = (row: ReceiptNotice) => differenceText(receiptDifference(row.amount, row.bills), row.differenceAs === "OPEN" ? null : row.differenceAs);
  const left = (row: ReceiptNotice) => row.unsettled === null ? "" : `ERP 未收 ${erpMoney(row.unsettled)}`;
  const dueChip = (row: ReceiptNotice) => due(row) ? <span className="cy-finance-chips"><StatusChip tone={row.dueDate === today ? "warning" : "danger"}>{row.dueDate === today ? "今天到期" : "已過期"}</StatusChip></span> : null;
  const total = rows.reduce((sum, row) => sum + (row.status === "WITHDRAWN" ? 0 : row.amount), 0);
  const empty = scope === "open" ? "沒有待處理的收款通知。" : "沒有符合的收款通知。";
  return <div className="cy-op-panel cy-finance-panel">
    <FeedbackBanner message={message} tone={tone} />
    <ListTools wide count={rows.length} hasMore={list?.more} loading={!list} create={canSubmit ? { label: "新增通知", onClick: () => setForm({ original: null }) } : undefined}
      search={{ value: q, onChange: setQ, label: "搜尋收款通知", placeholder: compact ? "客戶、金額、末五碼、單號" : "客戶、金額、末五碼、支票號碼、單號、業務" }}>
      <FilterMenu value={methods} onChange={setMethods} period={{ value: period, onChange: setPeriod }} sections={[{ key: "method", label: "方式", groups: [{ key: "all", options: PAYMENT_METHODS }] }]} />
      <CycleButton label="狀態" options={SCOPES} value={scope} onChange={setScope} />
    </ListTools>
    {list ? <p className="cy-finance-total">合計 <strong>{erpMoney(total)}</strong>（{rows.length} 筆）{list.more ? <span>只列出最近 {list.rows.length} 筆，更早的請用期間篩選</span> : null}</p> : null}
    {!list ? <Loading /> : compact ? <CompactTable label="收款通知" empty={empty}
      columns={[{ key: "date", label: "日期", width: 90 }, { key: "name", label: "客戶" }, { key: "amount", label: "金額", width: 80, align: "right" }, { key: "status", label: "狀態", width: 68, align: "center" }]}
      rows={rows.map(row => ({ key: row.id, label: receiptTitle(row), tone: row.status === "BOUNCED" ? "danger" : undefined, struck: row.status === "WITHDRAWN",
        cells: { date: formatDate(row.receivedDate), name: <CustomerName name={row.customerName} />, amount: erpMoney(row.amount), status: <ReceiptStatusChips row={row} /> },
        actions: <><span className="cy-ct-step">{[paymentMethodLabel(row.method), row.dueDate ? "到期 " + formatDate(row.dueDate) : reference(row)].filter(Boolean).join("　")}</span>{dueChip(row)}{gap(row) ? <span className="cy-ct-step">{gap(row)}</span> : null}{left(row) ? <span className="cy-ct-step">{left(row)}</span> : null}{actions(row)}</>,
        details: [{ label: "編號", value: row.customerNo }, { label: "業務", value: row.createdByName }, { label: row.method === "CHECK" ? "支票號碼" : "末五碼", value: reference(row), wide: row.method === "CHECK" },
          { label: "結帳單號", value: row.billNo, wide: true }, { label: "收款單號", value: row.receiptNo, wide: true }, { label: "差額", value: gap(row), wide: true }, { label: "備註", value: row.note, wide: true }] }))} />
      : <ListTable label="收款通知" minWidth={1180} widths={[44, 92, 82, undefined, 50, 104, 170, 92, 74, 152, 120, 74, rowActionsWidth(columns)]}
        heads={HEADS.map((head, index) => ({ key: head, label: head, align: index === 5 ? "right" : [0, 1, 4, 7, 11, 12].includes(index) ? "center" : undefined }))}>
        <tbody>{rows.map((row, index) => <tr key={row.id} className={row.status === "BOUNCED" ? "is-danger" : row.status === "WITHDRAWN" ? "is-struck" : undefined}>
          <td className="is-center">{index + 1}</td><td className="is-center">{formatDate(row.receivedDate)}</td><td>{row.customerNo || "—"}</td><td><CustomerName name={row.customerName} /></td>
          <td className="is-center">{paymentMethodLabel(row.method)}</td><td className="cy-num">{erpMoney(row.amount)}{gap(row) ? <small className="cy-finance-gap">{gap(row)}</small> : null}{left(row) ? <small className="cy-finance-gap is-danger">{left(row)}</small> : null}</td><td>{row.method === "CHECK" ? <>{row.checkNo}<div>{[row.bank, row.branch].filter(Boolean).join(" ")}</div></> : row.accountTail || "—"}</td>
          <td className="is-center">{row.dueDate ? formatDate(row.dueDate) : "—"}{dueChip(row)}</td><td>{row.createdByName}</td><td className="cy-finance-numbers">{row.billNo || row.receiptNo ? [row.billNo, row.receiptNo].join("、").split("、").filter(Boolean).map(value => <div key={value}>{value}</div>) : "—"}</td><td>{row.note || "—"}</td>
          <td className="is-center"><ReceiptStatusChips row={row} /></td><td>{actions(row)}</td></tr>)}
          {rows.length ? null : <tr><td colSpan={HEADS.length}>{empty}</td></tr>}</tbody>
      </ListTable>}
    {form ? <ReceiptFormDialog original={form.original} replaces={form.replaces} onClose={() => setForm(null)} onSaved={saved => { setForm(null); setMessage(`${saved.customerName}：${form.original ? "已儲存" : "已通知會計"}`); void load(); }} /> : null}
    {detail !== null ? <ReceiptDetailDialog key={detail} id={detail} onOpen={setDetail} onClose={() => setDetail(null)} onSeen={() => void load()} /> : null}
    {bounced ? <ReceiptBounceDialog row={bounced} canReconcile={canReconcile} onClose={() => setBounced(null)}
      onReplace={method => { setForm({ original: null, replaces: { row: bounced, method } }); setBounced(null); }}
      onSaved={action => { setMessage(`${bounced.customerName}：${EVENT_LABELS[action]}`); setBounced(null); void load(); }} /> : null}
    {settling ? <ReceiptReconcileDialog row={settling} onClose={() => setSettling(null)}
      onSaved={() => { setMessage(`${settling.customerName}：${EVENT_LABELS.reconcile}`); setSettling(null); void load(); }} /> : null}
    {promptDialog}
  </div>;
}
