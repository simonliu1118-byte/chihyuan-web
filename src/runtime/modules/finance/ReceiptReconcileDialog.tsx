import { useEffect, useState, type FormEvent } from "react";
import { checkErpNumbers, FINANCE_NOTE_LIMIT, paymentMethodLabel, type DocumentKinds, type ReceiptNotice } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { RecordSheet, type SheetRow } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { actOnReceipt, loadDocumentKinds } from "../../api/finance-client";
import { ErpNumbersInput, numberRows, typedNumbers } from "./ErpNumbersInput";
import { errorText } from "./finance-events";

/** 已對帳、已兌現（使用者 2026-12-29）：會計在這裡填 ERP 的結帳單號與收款單號，業務新增通知時不用填。 */
export function ReceiptReconcileDialog({ row, action, onClose, onSaved }: { row: ReceiptNotice; action: "reconcile" | "clear"; onClose: () => void; onSaved: () => void }) {
  const [kinds, setKinds] = useState<DocumentKinds | null>(null), [bills, setBills] = useState<string[]>([]), [receipts, setReceipts] = useState<string[]>([]), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useEffect(() => {
    let live = true;
    loadDocumentKinds().then(value => { if (live) { setKinds(value); setBills(numberRows(row.billNo, value.bill)); setReceipts(numberRows(row.receiptNo, value.receipt)); } })
      .catch(error => { if (live) reportError(errorText(error)); });
    return () => { live = false; };
  }, [row, reportError]);
  // 單別還沒讀到就不送單號，伺服器會保留原值。
  const billNo = kinds ? typedNumbers(bills) : row.billNo, receiptNo = kinds ? typedNumbers(receipts) : row.receiptNo;
  useUnsavedChangesGuard({ active: billNo !== row.billNo || receiptNo !== row.receiptNo || note !== "", blocked: busy });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setMessage(null);
    try {
      const check = (value: string, label: string) => checkErpNumbers(value, label, value.split("、").map(number => number.split("-")[0]));
      const numbers = { billNo: check(billNo, "結帳單號"), receiptNo: check(receiptNo, "收款單號") };
      setBusy(true);
      await actOnReceipt(row.id, row.revision, action, note, numbers); onSaved();
    } catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const full = "minmax(0,1fr)";
  const number = (label: string, value: string[], change: (value: string[]) => void, list: "bill" | "receipt") => ({ label, view: "",
    editGroup: <ErpNumbersInput label={label} rows={value} kinds={kinds?.[list] ?? []} disabled={busy || !kinds} onChange={change} /> });
  const rows: SheetRow[] = [
    { columns: "minmax(0,2fr) minmax(0,1fr)", cells: [{ label: "客戶", view: row.customerName }, { label: paymentMethodLabel(row.method), view: <strong>{erpMoney(row.amount)}</strong> }] },
    ...(row.customerUnpaid === null ? [] : [{ columns: full, cells: [{ label: "目前未收款", view: erpMoney(row.customerUnpaid) }] }]),
    ...(row.replaces?.receiptNo ? [{ columns: full, cells: [{ label: "原票收款單", view: `${row.replaces.receiptNo}（ERP 要沖回）` }] }] : []),
    { columns: full, cells: [number("結帳單號", bills, setBills, "bill")] },
    { columns: full, cells: [number("收款單號", receipts, setReceipts, "receipt")] },
    { columns: full, cells: [{ label: "說明", view: "", edit: <textarea className="cy-op-input" rows={2} value={note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => setNote(event.target.value)} /> }] },
  ];
  const confirmLabel = action === "clear" ? "已兌現" : "已對帳";
  return <Dialog open size="small" title={action === "clear" ? "票據已兌現" : row.method === "CHECK" ? "已對帳，等待兌現" : "已對帳"} showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-receipt-reconcile" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{confirmLabel}</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-receipt-reconcile" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label={confirmLabel} editing labels="left" rows={rows} />
    </form>
  </Dialog>;
}
