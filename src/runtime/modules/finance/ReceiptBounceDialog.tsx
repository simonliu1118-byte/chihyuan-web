import { useState, type FormEvent } from "react";
import { FINANCE_NOTE_LIMIT, type PaymentMethod, type ReceiptNotice } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { DateInput } from "../../../ui/forms/DateInput";
import { RecordSheet, type SheetRow } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { actOnReceipt } from "../../api/finance-client";
import { errorText } from "./finance-events";

type Way = "represent" | PaymentMethod | "close";
const WAYS: readonly { value: Way; label: string; accounting?: boolean }[] = [
  { value: "represent", label: "重新提示同一張票", accounting: true }, { value: "CHECK", label: "換票" }, { value: "TRANSFER", label: "改匯款" }, { value: "CASH", label: "改現金" },
  { value: "close", label: "其他", accounting: true },
];

/** 處理跳票（使用者 2026-12-29）：重新提示回到待兌現；換票、匯款、現金另開一筆通知補收；其他寫明結果結案。業務只能補收。 */
export function ReceiptBounceDialog({ row, canReconcile, onClose, onReplace, onSaved }: { row: ReceiptNotice; canReconcile: boolean; onClose: () => void;
  onReplace: (method: PaymentMethod) => void; onSaved: (action: "represent" | "close") => void }) {
  const ways = WAYS.filter(option => canReconcile || !option.accounting);
  const [way, setWay] = useState<Way>(ways[0].value), [dueDate, setDueDate] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useUnsavedChangesGuard({ active: dueDate !== "" || note !== "", blocked: busy });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (way !== "represent" && way !== "close") { onReplace(way); return; }
    setBusy(true); setMessage(null);
    try { await actOnReceipt(row.id, row.revision, way, note, way === "represent" ? { dueDate } : undefined); onSaved(way); }
    catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const full = "minmax(0,1fr)", replacing = way !== "represent" && way !== "close";
  const rows: SheetRow[] = [
    { columns: full, cells: [{ label: "客戶", view: row.customerName }] },
    { columns: full, cells: [{ label: "票據", view: `${row.checkNo}　${erpMoney(row.amount)}` }] },
    ...(row.receiptNo ? [{ columns: full, cells: [{ label: "收款單號", view: `${row.receiptNo}（ERP 要沖回）` }] }] : []),
    { columns: full, cells: [{ label: "處理方式", view: "", edit: <select className="cy-op-input" value={way} disabled={busy} data-enter-advance="true" onChange={event => setWay(event.target.value as Way)}>
      {ways.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> }] },
    ...(way === "represent" ? [{ columns: full, cells: [{ label: "提示日期", required: true, view: "", edit: <DateInput density="regular" className="cy-op-input" value={dueDate} disabled={busy} onChange={setDueDate} /> }] }] : []),
    ...(replacing ? [] : [{ columns: full, cells: [{ label: way === "close" ? "處理結果" : "說明", required: way === "close", view: "",
      edit: <textarea className="cy-op-input" rows={2} value={note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => setNote(event.target.value)} /> }] }]),
  ];
  return <Dialog open size="small" title="處理跳票" showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-receipt-bounce" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{replacing ? "填寫補收" : way === "close" ? "結案" : "重新提示"}</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-receipt-bounce" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="處理跳票" editing labels="left" rows={rows} />
    </form>
  </Dialog>;
}
