import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FINANCE_NOTE_LIMIT, isTaipeiPaid, payableChanged, PAYMENT_METHODS, paymentMethodLabel, type PayableList, type PayableRow, type PaymentMethod } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { taipeiToday } from "../../../../shared/erp-query-history";
import { IconButton } from "../../../ui/actions/IconButton";
import { RowActions, RowActionSlot, rowActionsWidth } from "../../../ui/actions/RowActions";
import { Icons } from "../../../ui/actions/icons";
import { CompactTable } from "../../../ui/data/CompactTable";
import { FilterMenu, NO_PERIOD } from "../../../ui/data/FilterMenu";
import { CycleButton, ListTools } from "../../../ui/data/ListTools";
import { LoadMoreRow } from "../../../ui/data/useLoadMore";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { DateInput } from "../../../ui/forms/DateInput";
import { RecordSheet, type SheetCell, type SheetRow } from "../../../ui/forms/RecordSheet";
import { formatDate, formatDateTime } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { SegmentedControl } from "../../../ui/primitives/SegmentedControl";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { clearPayableMarks, loadPayables, markPayables } from "../../api/finance-client";
import { errorText } from "./finance-events";

type Scope = "unpaid" | "taipei" | "all";
const SCOPES: readonly { value: Scope; label: string }[] = [{ value: "unpaid", label: "未付" }, { value: "taipei", label: "台北代付" }, { value: "all", label: "全部" }];
const HEADS = ["廠商編號", "供應商", "應付單號", "發票號碼", "單據日期", "金額", "付款", "付款日期／方式", "備註", "操作"];
const PAGE = 100;
const sum = (rows: readonly PayableRow[]) => rows.reduce((total, row) => total + row.amount, 0);

/** 應付帳款（使用者 2026-12-29）：ERP 分不出台北代付，由會計勾選標記；標記只存在網站，不寫回 ERP。 */
export function PayablesTab() {
  const compact = useCompactLayout();
  const [data, setData] = useState<PayableList | null>(null), [scope, setScope] = useState<Scope>("unpaid"), [q, setQ] = useState("");
  const [flags, setFlags] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD), [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [marking, setMarking] = useState<PayableRow[] | null>(null), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  useEffect(() => {
    const controller = new AbortController();
    loadPayables(controller.signal).then(setData).catch(error => { if (!controller.signal.aborted) reportError(errorText(error)); });
    return () => controller.abort();
  }, [reportError]);
  const all = data?.rows ?? [], taipei = all.filter(isTaipeiPaid), unpaid = all.filter(row => !isTaipeiPaid(row));
  const rows = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    return (data?.rows ?? []).filter(row => {
      if (scope === "unpaid" && isTaipeiPaid(row) || scope === "taipei" && !isTaipeiPaid(row)) return false;
      // 台北代付用付款日期對帳，其他用單據日期。
      const day = scope === "taipei" ? row.mark?.paidDate ?? "" : row.documentDate;
      if (period.from && day < period.from || period.to && day > period.to) return false;
      if (flags.length && !flags.some(flag => flag === "changed" ? payableChanged(row) : flag === "gone" ? !row.inErp : flag === "none" ? !row.mark : row.mark?.method === flag)) return false;
      return !keyword || [row.supplierNo, row.supplierName, row.payableNo, row.invoiceNo].some(value => value.toLowerCase().includes(keyword));
    });
  }, [data, scope, q, flags, period]);
  // 換條件就清掉勾選，避免標記到看不見的單。
  useEffect(() => { setPicked(new Set()); setShown(PAGE); }, [scope, q, flags, period]);
  const chosen = rows.filter(row => picked.has(row.payableNo)), everything = rows.length > 0 && chosen.length === rows.length;
  const toggle = (no: string) => setPicked(current => { const next = new Set(current); if (!next.delete(no)) next.add(no); return next; });
  const apply = (next: PayableRow[], text: string) => { setData(current => current ? { ...current, rows: next } : current); setPicked(new Set()); setMessage(text); };
  async function clear(targets: PayableRow[]) {
    if (!await confirm({ title: "取消標記", description: `取消 ${targets.length} 張應付單的標記？`, confirmLabel: "取消標記" })) return;
    setBusy(true); setMessage(null);
    try { apply((await clearPayableMarks(targets.map(row => row.payableNo))).rows, `已取消 ${targets.length} 張的標記`); } catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  const tick = (row: PayableRow) => <input type="checkbox" aria-label={"勾選 " + row.payableNo} checked={picked.has(row.payableNo)} disabled={busy} onChange={() => toggle(row.payableNo)} />;
  const tickAll = <input type="checkbox" aria-label="全選目前篩選的應付單" checked={everything} disabled={busy || !rows.length}
    ref={node => { if (node) node.indeterminate = chosen.length > 0 && !everything; }} onChange={() => setPicked(everything ? new Set() : new Set(rows.map(row => row.payableNo)))} />;
  const state = (row: PayableRow) => <span className="cy-finance-chips"><StatusChip tone={isTaipeiPaid(row) ? "success" : "warning"}>{isTaipeiPaid(row) ? "台北代付" : "未付"}</StatusChip>
    {payableChanged(row) ? <StatusChip tone="danger">金額已變</StatusChip> : null}{row.inErp ? null : <StatusChip>ERP 已無</StatusChip>}</span>;
  const paid = (row: PayableRow) => [row.mark?.paidDate ? formatDate(row.mark.paidDate) : "", paymentMethodLabel(row.mark?.method)].filter(Boolean).join(" ") || "—";
  const amount = (row: PayableRow) => <>{erpMoney(row.amount)}{payableChanged(row) ? <small className="cy-finance-old">標記時 {erpMoney(row.mark!.amount)}</small> : null}</>;
  const actions = (row: PayableRow) => <RowActions>
    <IconButton variant="table" icon={Icons.edit} label={"標記付款 " + row.payableNo} tooltip="標記付款" disabled={busy} onClick={() => setMarking([row])} />
    {row.mark ? <IconButton variant="table" icon={Icons.undo} label={"取消標記 " + row.payableNo} tooltip="取消標記" disabled={busy} onClick={() => void clear([row])} /> : <RowActionSlot />}
  </RowActions>;
  const visible = rows.slice(0, shown), empty = !data?.sync.fetchedAt ? "還沒有從 ERP 讀入應付帳款。" : "沒有符合的應付帳款。", marked = chosen.filter(row => row.mark);
  return <div className="cy-op-panel cy-finance-panel">
    <FeedbackBanner message={message} tone={tone} />
    <ListTools wide count={rows.length} loading={!data} search={{ value: q, onChange: setQ, label: "搜尋應付帳款", placeholder: compact ? "廠商、應付單號、發票" : "廠商編號、供應商、應付單號、發票號碼" }}>
      <FilterMenu value={flags} onChange={setFlags} period={{ value: period, onChange: setPeriod }} sections={[
        { key: "method", label: "付款方式", groups: [{ key: "all", options: [...PAYMENT_METHODS, { value: "none", label: "未填" }] }] },
        { key: "state", label: "要確認", groups: [{ key: "all", options: [{ value: "changed", label: "金額已變" }, { value: "gone", label: "ERP 已無此單" }] }] }]} />
      <CycleButton label="付款" options={SCOPES} value={scope} onChange={setScope} />
    </ListTools>
    {data ? <div className="cy-finance-bar">
      <p className="cy-finance-total">{chosen.length ? <>已勾選 {chosen.length} 張 <strong>{erpMoney(sum(chosen))}</strong></>
        : <>未付 <strong>{erpMoney(sum(unpaid))}</strong>（{unpaid.length} 張）　台北代付 <strong>{erpMoney(sum(taipei))}</strong>（{taipei.length} 張）</>}
        {data.sync.fetchedAt ? <span>ERP 資料 {formatDateTime(data.sync.fetchedAt)}</span> : null}</p>
      <div><button type="button" className="cy-op-button primary" disabled={busy || !chosen.length} onClick={() => setMarking(chosen)}>標記付款</button>
        <button type="button" className="cy-op-button" disabled={busy || !marked.length} onClick={() => void clear(marked)}>取消標記</button></div>
    </div> : null}
    {!data ? <Loading /> : compact ? <CompactTable label="應付帳款" empty={empty}
      columns={[{ key: "tick", label: "勾選", head: tickAll, width: 32, align: "center" }, { key: "name", label: "供應商" }, { key: "date", label: "單據日期", width: 90 }, { key: "amount", label: "金額", width: 96, align: "right" }]}
      rows={visible.map(row => ({ key: row.payableNo, label: row.payableNo, cells: { tick: tick(row), name: row.supplierName, date: formatDate(row.documentDate), amount: amount(row) },
        actions: <><span className="cy-ct-step">{state(row)}</span>{row.mark ? <span className="cy-ct-step">{paid(row)}</span> : null}{actions(row)}</>,
        details: [{ label: "應付單", value: row.payableNo, wide: true }, { label: "廠商", value: row.supplierNo }, { label: "發票", value: row.invoiceNo }, { label: "備註", value: row.mark?.note, wide: true }] }))} />
      : <div className="cy-op-table-wrap"><table className="cy-op-table cy-finance-table" aria-label="應付帳款">
        <colgroup>{[38, 82, undefined, 152, 110, 92, 112, 92, 130, undefined, rowActionsWidth(2)].map((width, index) => <col key={index} style={width ? { width } : undefined} />)}</colgroup>
        <thead><tr><th scope="col" className="cy-finance-center">{tickAll}</th>{HEADS.map((head, index) => <th key={head} scope="col" className={index === 5 ? "cy-num" : [4, 6, 9].includes(index) ? "cy-finance-center" : undefined}>{head}</th>)}</tr></thead>
        <tbody>{visible.map(row => <tr key={row.payableNo}><td className="cy-finance-center">{tick(row)}</td><td>{row.supplierNo}</td><td>{row.supplierName}</td><td>{row.payableNo}</td><td>{row.invoiceNo || "—"}</td>
          <td className="cy-finance-center">{formatDate(row.documentDate)}</td><td className="cy-num">{amount(row)}</td><td className="cy-finance-center">{state(row)}</td><td>{paid(row)}</td><td>{row.mark?.note || "—"}</td><td>{actions(row)}</td></tr>)}
          {rows.length ? null : <tr><td colSpan={HEADS.length + 1}>{empty}</td></tr>}</tbody>
      </table></div>}
    <LoadMoreRow auto hasMore={rows.length > shown} loading={false} onMore={() => setShown(count => count + PAGE)} />
    {marking ? <MarkDialog rows={marking} onClose={() => setMarking(null)} onSaved={next => { apply(next, `已標記 ${marking.length} 張`); setMarking(null); }} /> : null}
    {confirmationDialog}
  </div>;
}

function MarkDialog({ rows, onClose, onSaved }: { rows: PayableRow[]; onClose: () => void; onSaved: (rows: PayableRow[]) => void }) {
  const old = rows.length === 1 ? rows[0].mark : null;
  const [mark, setMark] = useState<"TAIPEI" | "PLANNED">(old?.mark ?? "TAIPEI"), [paidDate, setPaidDate] = useState(old?.paidDate ?? taipeiToday());
  const [method, setMethod] = useState<PaymentMethod | "">(old?.method ?? ""), [note, setNote] = useState(old?.note ?? ""), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage(null);
    try { onSaved((await markPayables({ payableNos: rows.map(row => row.payableNo), mark, method: method || null, paidDate: mark === "TAIPEI" ? paidDate : null, note })).rows); }
    catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const full = "minmax(0,1fr)";
  const methodCell: SheetCell = { label: "付款方式", required: mark === "PLANNED", view: "", edit: <select className="cy-op-input" value={method} disabled={busy} onChange={event => setMethod(event.target.value as PaymentMethod | "")}>
    <option value="">{mark === "PLANNED" ? "請選擇" : "不填"}</option>{PAYMENT_METHODS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> };
  const sheet: SheetRow[] = [
    { columns: "minmax(0,2fr) minmax(0,1fr)", cells: [{ label: rows.length === 1 ? "應付單" : "張數", view: rows.length === 1 ? `${rows[0].supplierName}　${rows[0].payableNo}` : `${rows.length} 張應付單` },
      { label: "金額", view: <strong>{erpMoney(sum(rows))}</strong> }] },
    { columns: full, cells: [{ label: "標記", view: "", editGroup: <SegmentedControl label="標記" value={mark} disabled={busy} options={[{ value: "TAIPEI", label: "台北代付" }, { value: "PLANNED", label: "只記付款方式" }] as const} onChange={setMark} /> }] },
    mark === "TAIPEI" ? { columns: "minmax(0,1fr) minmax(0,1fr)", cells: [{ label: "付款日期", required: true, view: "", edit: <DateInput density="regular" className="cy-op-input" value={paidDate} disabled={busy} onChange={setPaidDate} /> }, methodCell] }
      : { columns: full, cells: [methodCell] },
    { columns: full, cells: [{ label: "備註", view: "", edit: <textarea className="cy-op-input" rows={2} value={note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => setNote(event.target.value)} /> }] },
  ];
  return <Dialog open size="small" title="標記付款" showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-payable-mark" className="cy-op-button primary" disabled={busy}>儲存</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-payable-mark" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="標記付款" editing rows={sheet} />
    </form>
  </Dialog>;
}
