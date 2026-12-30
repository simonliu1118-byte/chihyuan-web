import { useEffect, useState, type FormEvent } from "react";
import { invoiceLabel, type SalesOrderDetail } from "../../../../shared/sales-work-order";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { RecordSheet } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { formatDate } from "../../../ui/foundation/format";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { actOnSalesOrder, loadSalesOrder, loadSalesOrderSettings } from "../../api/sales-order-client";
import { errorText } from "../finance/finance-events";
import { OrderLines } from "./OrderLines";

/** 內勤照這裡的內容打進 ERP，再填回銷貨單號；送出後由查詢程式讀回核對。 */
export function ErpNumberDialog({ id, onClose, onSaved }: { id: number; onClose: () => void; onSaved: (order: SalesOrderDetail) => void }) {
  const [order, setOrder] = useState<SalesOrderDetail | null>(null), [kind, setKind] = useState(""), [value, setValue] = useState(""), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useUnsavedChangesGuard({ active: value !== "", blocked: busy });
  useEffect(() => {
    let active = true;
    Promise.all([loadSalesOrder(id), loadSalesOrderSettings()]).then(([detail, { settings }]) => { if (active) { setOrder(detail); setKind(settings.documentKind); } }, error => { if (active) reportError(errorText(error)); });
    return () => { active = false; };
  }, [id, reportError]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!order || busy) return;
    setBusy(true); setMessage(null);
    try { onSaved(await actOnSalesOrder(order.id, order.revision, "erpNo", { erpNo: value })); } catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  // 只打數字時前面自動接設定的單別；貼完整單號就照貼的。
  const digits = !/[^\d]/.test(value.trim());
  return <Dialog open size="large" title="填銷貨單號" showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-order-number" className="cy-op-button primary" disabled={busy || !order || !value.trim()}>送出並讀取 ERP</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    {!order ? <Loading /> : <form id="cy-order-number" className="cy-order-number" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="工單內容" editing={false} mobileColumns={2} rows={[
        { columns: "repeat(4,minmax(0,1fr))", cells: [{ label: "客戶", view: order.customerNo + " " + order.customerName }, { label: "單據日期", view: order.documentDate ? formatDate(order.documentDate) : "輸入當天" }, { label: "發票", view: invoiceLabel(order.invoiceKind) }, { label: "單據價格", view: order.hidePrice ? "不顯示價格" : "顯示" }] },
        { columns: "minmax(0,1fr) minmax(0,1fr)", cells: [{ label: "備註", span: 2, view: order.note }] }]} />
      <OrderLines order={{ ...order, erp: null }} />
      <div className="cy-order-number-input"><span>銷貨單號</span>{kind && digits ? <b>{kind} -</b> : null}
        <input aria-label="銷貨單號" className="cy-op-input" autoFocus required inputMode={kind ? "numeric" : undefined} autoComplete="off" maxLength={24} disabled={busy} value={value} onChange={event => setValue(event.target.value)} /></div>
    </form>}
  </Dialog>;
}
