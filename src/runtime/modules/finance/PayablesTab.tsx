import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { FINANCE_NOTE_LIMIT, isPayablePaid, PAYABLE_MARKS, payableChanged, PAYMENT_METHODS, type PayableList, type PayableMarkKind, type PayableRow, type PaymentMethod } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { taipeiToday } from "../../../../shared/erp-query-history";
import { ErpMenu } from "../../../ui/actions/RecordActions";
import { FilterMenu, NO_PERIOD } from "../../../ui/data/FilterMenu";
import { CycleButton, ListTools } from "../../../ui/data/ListTools";
import { ResultRow } from "../../../ui/data/ResultRow";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { DateInput } from "../../../ui/forms/DateInput";
import { RecordSheet, type SheetCell, type SheetRow } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { formatDateTime } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../../ui/layout/MasterDetail";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { SegmentedControl } from "../../../ui/primitives/SegmentedControl";
import { clearPayableMarks, loadPayables, loadPayableSync, markPayables, refreshPayables } from "../../api/finance-client";
import { errorText } from "./finance-events";
import { PayableBills } from "./PayableBills";
import { useErpRefresh } from "./useErpRefresh";

type Scope = "unpaid" | "paid" | "all";
const SCOPES: readonly { value: Scope; label: string }[] = [{ value: "unpaid", label: "未付" }, { value: "paid", label: "已付" }, { value: "all", label: "全部" }];
type Supplier = { no: string; name: string; rows: PayableRow[] };
/** 左邊第一列：一般廠商全部放在同一張表，方便一次勾選很多家。 */
const EVERY = "";
const sum = (rows: readonly PayableRow[]) => rows.reduce((total, row) => total + row.amount, 0);
const unpaidOf = (rows: readonly PayableRow[]) => rows.filter(row => !isPayablePaid(row));

/**
 * 應付帳款（使用者 2026-12-30）：每晚從 ERP 整份更新，左邊廠商、右邊應付憑單，和未收款同一種版面。
 * 標記只存在網站、不寫回 ERP；已付款、台北代付不算未付。財務設定選的廠商另外列在最上面，不混進一般廠商的合計。
 */
export function PayablesTab() {
  const compact = useCompactLayout(), pane = useMasterDetailPane();
  const [data, setData] = useState<PayableList | null>(null), [scope, setScope] = useState<Scope>("unpaid"), [q, setQ] = useState("");
  const [flags, setFlags] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD), [no, setNo] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [marking, setMarking] = useState<PayableRow[] | null>(null), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  const alive = useRef(true);
  const load = useCallback(async () => {
    try { const next = await loadPayables(); if (alive.current) setData(next); } catch (error) { if (alive.current) reportError(errorText(error)); }
  }, [reportError]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  const { updating, behind, refresh } = useErpRefresh({ sync: data?.sync, start: refreshPayables, check: loadPayableSync, reload: load,
    onSync: sync => { setMessage(null); setData(current => current ? { ...current, sync } : current); }, onDone: () => setMessage("應付帳款已更新"), onError: reportError });
  const { apart, general } = useMemo(() => {
    const keyword = q.trim().toLowerCase(), found = new Map<string, Supplier>();
    for (const row of data?.rows ?? []) {
      if (scope !== "all" && isPayablePaid(row) !== (scope === "paid")) continue;
      if (period.from && row.documentDate < period.from || period.to && row.documentDate > period.to) continue;
      if (flags.length && !flags.some(flag => flag === "changed" ? payableChanged(row) : flag === "none" ? !row.mark : row.mark?.mark === flag)) continue;
      if (keyword && ![row.supplierNo, row.supplierName, row.payableNo, row.invoiceNo].some(value => value.toLowerCase().includes(keyword))) continue;
      const supplier = found.get(row.supplierNo) ?? { no: row.supplierNo, name: row.supplierName, rows: [] };
      supplier.rows.push(row); found.set(row.supplierNo, supplier);
    }
    const separate = data?.separate ?? [];
    return { apart: separate.flatMap(code => found.get(code) ?? []), general: [...found.values()].filter(supplier => !separate.includes(supplier.no)) };
  }, [data, scope, q, flags, period]);
  const every: Supplier = { no: EVERY, name: "全部一般廠商", rows: general.flatMap(supplier => supplier.rows) };
  const suppliers = [...apart, ...general];
  const selected = no === EVERY && every.rows.length ? every : suppliers.find(supplier => supplier.no === no) ?? (compact ? null : every.rows.length ? every : suppliers[0] ?? null);
  // 換廠商或條件就清掉勾選，避免標記到看不見的單。
  const selectedNo = selected?.no;
  useEffect(() => { setPicked(new Set()); }, [selectedNo, scope, q, flags, period]);
  const chosen = selected?.rows.filter(row => picked.has(row.payableNo)) ?? [], marked = chosen.filter(row => row.mark);
  const apply = (rows: PayableRow[], text: string) => { setData(current => current ? { ...current, rows } : current); setPicked(new Set()); setMessage(text); };
  async function clear(targets: PayableRow[]) {
    if (!await confirm({ title: "取消標記", description: `取消 ${targets.length} 張應付憑單的標記？`, confirmLabel: "取消標記" })) return;
    setBusy(true); setMessage(null);
    try { apply((await clearPayableMarks(targets.map(row => row.payableNo))).rows, `已取消 ${targets.length} 張的標記`); } catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  const line = (supplier: Supplier) => <ResultRow key={supplier.no || "every"} lead={supplier.no || "合計"} leadKind="customer" name={supplier.name} selected={selected?.no === supplier.no}
    extra={<span className="cy-finance-amount">{erpMoney(sum(supplier.rows))}</span>} onClick={() => { setNo(supplier.no); pane.open(); }} />;
  const empty = !data?.sync.fetchedAt ? "還沒有從 ERP 讀入應付帳款。" : "沒有符合的應付帳款。";
  const total = (rows: readonly PayableRow[]) => `${rows.length} 張`;
  return <div className="cy-finance-panel">
    <FeedbackBanner message={message} tone={tone} />
    {data?.sync.error && !updating ? <p className="cy-notice cy-notice-warning">最近一次更新沒有成功：{data.sync.error}</p> : null}
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="應付帳款廠商清單">
        <ListTools count={suppliers.length} loading={!data} search={{ value: q, onChange: setQ, label: "搜尋應付帳款", placeholder: "廠商編號、名稱、應付憑單、發票" }}>
          <FilterMenu value={flags} onChange={setFlags} period={{ value: period, onChange: setPeriod }} sections={[
            { key: "mark", label: "標記", groups: [{ key: "all", options: [{ value: "none", label: "未標記" }, ...PAYABLE_MARKS, { value: "changed", label: "金額已變" }] }] }]} />
          <ErpMenu busy={updating} behind={behind} items={[{ label: "立即同步", onClick: () => void refresh() }]} />
          <CycleButton label="付款" options={SCOPES} value={scope} onChange={setScope} />
        </ListTools>
        <div className="cy-op-list">
          {apart.length ? <p className="cy-finance-group">分開列</p> : null}
          {apart.map(line)}
          {general.length ? <p className="cy-finance-group">一般廠商</p> : null}
          {general.length > 1 ? line(every) : null}
          {general.map(line)}
          {!data ? <Loading /> : suppliers.length ? null : <div className="cy-op-empty">{empty}</div>}
        </div>
        {data?.sync.fetchedAt ? <p className="cy-finance-list-foot">ERP 資料 {formatDateTime(data.sync.fetchedAt)}</p> : null}
      </section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="應付帳款清單" onBack={pane.close} />
        {selected ? <div className="cy-erp-receivable-detail">
          <div className="cy-record-header"><h2 className="cy-item-title"><span className="cy-item-title-text">{selected.no ? `${selected.no}｜${selected.name}` : selected.name}</span></h2></div>
          <div className="cy-finance-bar">
            <p className="cy-finance-total">{chosen.length ? <>已勾選 {chosen.length} 張 <strong>{erpMoney(sum(chosen))}</strong></>
              : <>未付 <strong>{erpMoney(sum(unpaidOf(selected.rows)))}</strong>（{total(unpaidOf(selected.rows))}）{selected.rows.some(isPayablePaid) ? <>　已付 <strong>{erpMoney(sum(selected.rows.filter(isPayablePaid)))}</strong>（{total(selected.rows.filter(isPayablePaid))}）</> : null}</>}</p>
            <div><button type="button" className="cy-op-button" disabled={busy || !marked.length} onClick={() => void clear(marked)}>取消標記</button>
              <button type="button" className="cy-op-button primary" disabled={busy || !chosen.length} onClick={() => setMarking(chosen)}>標記</button></div>
          </div>
          <PayableBills key={selected.no} label={selected.name} rows={selected.rows} withSupplier={!selected.no} picked={picked} busy={busy} onPick={setPicked} onMark={row => setMarking([row])} onClear={row => void clear([row])} />
        </div> : <MasterDetailEmpty title="尚未選擇廠商" loading={!data} />}
      </section>
    </div>
    {marking ? <MarkDialog rows={marking} onClose={() => setMarking(null)} onSaved={next => { apply(next, `已標記 ${marking.length} 張`); setMarking(null); }} /> : null}
    {confirmationDialog}
  </div>;
}

function MarkDialog({ rows, onClose, onSaved }: { rows: PayableRow[]; onClose: () => void; onSaved: (rows: PayableRow[]) => void }) {
  const old = rows.length === 1 ? rows[0].mark : null;
  const [mark, setMark] = useState<PayableMarkKind>(old?.mark ?? "RECONCILED"), [paidDate, setPaidDate] = useState(old?.paidDate ?? taipeiToday());
  const [method, setMethod] = useState<PaymentMethod | "">(old?.method ?? ""), [note, setNote] = useState(old?.note ?? ""), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage(null);
    try { onSaved((await markPayables({ payableNos: rows.map(row => row.payableNo), mark, method: method || null, paidDate: mark === "RECONCILED" ? null : paidDate, note })).rows); }
    catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const full = "minmax(0,1fr)";
  const methodCell: SheetCell = { label: mark === "RECONCILED" ? "預計付款方式" : "付款方式", view: "", edit: <select className="cy-op-input" value={method} disabled={busy} onChange={event => setMethod(event.target.value as PaymentMethod | "")}>
    <option value="">不填</option>{PAYMENT_METHODS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> };
  const sheet: SheetRow[] = [
    { columns: "minmax(0,2fr) minmax(0,1fr)", cells: [{ label: rows.length === 1 ? "應付憑單" : "張數", view: rows.length === 1 ? `${rows[0].supplierName}　${rows[0].payableNo}` : `${rows.length} 張應付憑單` },
      { label: "金額", view: <strong>{erpMoney(sum(rows))}</strong> }] },
    { columns: full, cells: [{ label: "標記", view: "", editGroup: <SegmentedControl label="標記" value={mark} disabled={busy} options={PAYABLE_MARKS} onChange={setMark} /> }] },
    mark !== "RECONCILED" ? { columns: "minmax(0,1fr) minmax(0,1fr)", cells: [{ label: "付款日期", required: true, view: "", edit: <DateInput density="regular" className="cy-op-input" value={paidDate} disabled={busy} onChange={setPaidDate} /> }, methodCell] }
      : { columns: full, cells: [methodCell] },
    { columns: full, cells: [{ label: "備註", view: "", edit: <textarea className="cy-op-input" rows={2} value={note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => setNote(event.target.value)} /> }] },
  ];
  return <Dialog open size="small" title="標記應付憑單" showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-payable-mark" className="cy-op-button primary" disabled={busy}>儲存</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-payable-mark" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="標記應付憑單" editing labels="left" rows={sheet} />
    </form>
  </Dialog>;
}
