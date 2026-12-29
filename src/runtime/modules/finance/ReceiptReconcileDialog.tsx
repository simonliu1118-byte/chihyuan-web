import { useEffect, useState, type FormEvent } from "react";
import { billsTotal, checkErpNumbers, differenceOptions, differenceText, FINANCE_NOTE_LIMIT, paymentMethodLabel, receiptDifference, splitErpNumbers,
  type DifferenceAs, type DocumentKinds, type ReceiptBillOption, type ReceiptNotice } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { ListTable } from "../../../ui/data/ListTable";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { RecordSheet, type SheetRow } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { formatDate } from "../../../ui/foundation/format";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { actOnReceipt, loadDocumentKinds, loadReceiptBills } from "../../api/finance-client";
import { ErpNumbersInput, numberRows, typedNumbers } from "./ErpNumbersInput";
import { errorText } from "./finance-events";

/** 已對帳（使用者 2026-12-30）：結帳單從 ERP 未收款勾選，金額不同可以選處理方式，沒選就留在待處理；收款單號必填。 */
export function ReceiptReconcileDialog({ row, onClose, onSaved }: { row: ReceiptNotice; onClose: () => void; onSaved: () => void }) {
  const [kinds, setKinds] = useState<DocumentKinds | null>(null), [bills, setBills] = useState<ReceiptBillOption[] | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [as, setAs] = useState<DifferenceAs | "">("");
  const [receipts, setReceipts] = useState<string[]>([]), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [touched, setTouched] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([loadDocumentKinds(), loadReceiptBills(row.id)]).then(([nextKinds, nextBills]) => {
      if (!live) return;
      const before = new Set(splitErpNumbers(row.billNo));
      setKinds(nextKinds); setReceipts(numberRows(row.receiptNo, nextKinds.receipt));
      setBills(nextBills); setPicked(new Set(nextBills.filter(bill => before.has(bill.no)).map(bill => bill.no)));
    }).catch(error => { if (live) reportError(errorText(error)); });
    return () => { live = false; };
  }, [row, reportError]);
  const ready = kinds !== null && bills !== null, chosen = (bills ?? []).filter(bill => picked.has(bill.no)), difference = receiptDifference(row.amount, chosen);
  const options = difference ? differenceOptions(difference) : [], handling = options.some(option => option.value === as) ? as as DifferenceAs : null;
  useUnsavedChangesGuard({ active: touched, blocked: busy });
  const toggle = (no: string) => { setTouched(true); setPicked(current => { const next = new Set(current); if (!next.delete(no)) next.add(no); return next; }); };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    setMessage(null);
    try {
      const typed = typedNumbers(receipts);
      if (!typed) throw new Error("請填寫收款單號");
      const receiptNo = checkErpNumbers(typed, "收款單號", typed.split("、").map(number => number.split("-")[0]));
      setBusy(true);
      await actOnReceipt(row.id, row.revision, "reconcile", note, { bills: chosen.map(bill => bill.no), differenceAs: handling, receiptNo }); onSaved();
    } catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const full = "minmax(0,1fr)";
  const head: SheetRow[] = [
    { columns: "minmax(0,2fr) minmax(0,1fr)", cells: [{ label: "客戶", view: row.customerName }, { label: paymentMethodLabel(row.method), view: <strong>{erpMoney(row.amount)}</strong> }] },
    ...(row.replaces?.receiptNo ? [{ columns: full, cells: [{ label: "原票收款單", view: `${row.replaces.receiptNo}（ERP 要沖回）` }] }] : []),
  ];
  const rows: SheetRow[] = [
    { columns: full, cells: [{ label: "勾選合計", view: chosen.length ? <><strong>{erpMoney(billsTotal(chosen))}</strong>{difference ? <strong className="cy-finance-difference">{differenceText(difference, null)}</strong> : null}</> : "—" }] },
    ...(difference ? [{ columns: full, cells: [{ label: difference > 0 ? "溢收處理" : "少收處理", view: "", edit: <select className="cy-op-input" value={handling ?? ""} disabled={busy}
      onChange={event => { setTouched(true); setAs(event.target.value as DifferenceAs | ""); }}><option value="">先不選，留在待處理</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> }] }] : []),
    { columns: full, cells: [{ label: "收款單號", required: true, view: "", editGroup: <ErpNumbersInput label="收款單號" rows={receipts} kinds={kinds?.receipt ?? []} disabled={busy || !ready} onChange={next => { setTouched(true); setReceipts(next); }} /> }] },
    { columns: full, cells: [{ label: "說明", view: "", edit: <textarea className="cy-op-input" rows={2} value={note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => { setTouched(true); setNote(event.target.value); }} /> }] },
  ];
  return <Dialog open size="small" title={row.method === "CHECK" ? "已對帳，等待兌現" : "已對帳"} showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-receipt-reconcile" className="cy-op-button primary" disabled={busy || !ready} aria-busy={busy || undefined}>已對帳</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-receipt-reconcile" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="收款通知" editing={false} labels="left" rows={head} />
      {!bills ? <Loading inline /> : <div className="cy-finance-pick"><ListTable label="未收款的結帳單" minWidth={0} widths={[36, undefined, 92, 84]}
        heads={[{ key: "tick", label: "", align: "center" }, { key: "no", label: "結帳單號" }, { key: "date", label: "日期", align: "center" }, { key: "unpaid", label: "未收", align: "right" }]}>
        <tbody>{bills.map(bill => <tr key={bill.no}><td className="is-center"><input type="checkbox" aria-label={"勾選 " + bill.no} checked={picked.has(bill.no)} disabled={busy} onChange={() => toggle(bill.no)} /></td>
          <td>{bill.no}</td><td className="is-center">{formatDate(bill.date)}</td><td className="cy-num">{erpMoney(bill.unpaid)}</td></tr>)}
          {bills.length ? null : <tr><td colSpan={4}>這位客戶在 ERP 沒有未收款的結帳單。</td></tr>}</tbody></ListTable></div>}
      <RecordSheet label="對帳" editing labels="left" rows={rows} />
    </form>
  </Dialog>;
}
