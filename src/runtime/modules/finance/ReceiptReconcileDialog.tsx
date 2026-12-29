import { useState, type FormEvent } from "react";
import { ERP_BILL_KINDS, ERP_RECEIPT_KINDS, FINANCE_NOTE_LIMIT, normalizeErpNumbers, paymentMethodLabel, type ReceiptNotice } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { RecordSheet, type SheetRow } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { actOnReceipt } from "../../api/finance-client";
import { errorText } from "./finance-events";

/** 已對帳、已兌現（使用者 2026-12-29）：會計在這裡填 ERP 的結帳單號與收款單號，業務新增通知時不用填。 */
export function ReceiptReconcileDialog({ row, action, onClose, onSaved }: { row: ReceiptNotice; action: "reconcile" | "clear"; onClose: () => void; onSaved: () => void }) {
  const [billNo, setBillNo] = useState(row.billNo), [receiptNo, setReceiptNo] = useState(row.receiptNo), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useUnsavedChangesGuard({ active: billNo !== row.billNo || receiptNo !== row.receiptNo || note !== "", blocked: busy });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setMessage(null);
    try {
      const numbers = { billNo: normalizeErpNumbers(billNo, "結帳單號", ERP_BILL_KINDS), receiptNo: normalizeErpNumbers(receiptNo, "收款單號", ERP_RECEIPT_KINDS) };
      setBusy(true);
      await actOnReceipt(row.id, row.revision, action, note, numbers); onSaved();
    } catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const full = "minmax(0,1fr)";
  const number = (label: string, value: string, change: (value: string) => void, placeholder: string) => ({ label, view: "", edit: <input className="cy-op-input" value={value} maxLength={300} disabled={busy}
    placeholder={placeholder} autoCapitalize="characters" autoComplete="off" data-enter-advance="true" onChange={event => change(event.target.value)} /> });
  const rows: SheetRow[] = [
    { columns: "minmax(0,2fr) minmax(0,1fr)", cells: [{ label: "客戶", view: row.customerName }, { label: paymentMethodLabel(row.method), view: <strong>{erpMoney(row.amount)}</strong> }] },
    ...(row.customerUnpaid === null ? [] : [{ columns: full, cells: [{ label: "目前未收款", view: erpMoney(row.customerUnpaid) }] }]),
    { columns: full, cells: [number("結帳單號", billNo, setBillNo, "611A-20261201001，多張用逗號分開")] },
    { columns: full, cells: [number("收款單號", receiptNo, setReceiptNo, "631A-20261201001")] },
    { columns: full, cells: [{ label: "說明", view: "", edit: <textarea className="cy-op-input" rows={2} value={note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => setNote(event.target.value)} /> }] },
  ];
  const confirmLabel = action === "clear" ? "已兌現" : "已對帳";
  return <Dialog open size="small" title={action === "clear" ? "票據已兌現" : row.method === "CHECK" ? "已對帳，等待兌現" : "已對帳"} showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-receipt-reconcile" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{confirmLabel}</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-receipt-reconcile" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label={confirmLabel} editing rows={rows} />
    </form>
  </Dialog>;
}
