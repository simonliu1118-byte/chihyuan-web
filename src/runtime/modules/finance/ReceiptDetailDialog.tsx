import { ListTable } from "../../../ui/data/ListTable";
import { useEffect, useState } from "react";
import { differenceText, paymentMethodLabel, receiptDifference, type ReceiptDetail } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDate, formatDateTime } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { RecordSheet, type SheetRow } from "../../../ui/forms/RecordSheet";
import { Dialog } from "../../../ui/overlays/Dialog";
import { loadReceipt, loadReceiptPhoto, markReceiptSeen } from "../../api/finance-client";
import { EVENT_LABELS, ReceiptStatusChips } from "./receipt-actions";

/** 一筆收款通知的完整內容、照片與往來紀錄；業務點開就算看過會計的提醒。 */
export function ReceiptDetailDialog({ id, onClose, onSeen, onOpen }: { id: number; onClose: () => void; onSeen: () => void; onOpen: (id: number) => void }) {
  const [data, setData] = useState<ReceiptDetail | null>(null), [photo, setPhoto] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true, url: string | null = null;
    const fail = (reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "收款通知載入失敗"); };
    loadReceipt(id).then(next => {
      if (!active) return;
      setData(next);
      if (next.unread) void markReceiptSeen(id).then(() => { if (active) onSeen(); }).catch(() => undefined);
      if (next.photoId) loadReceiptPhoto(id).then(value => { url = value; if (active) setPhoto(value); else URL.revokeObjectURL(value); }).catch(fail);
    }).catch(fail);
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const compact = useCompactLayout(), isTransfer = data?.method === "TRANSFER", isCheck = data?.method === "CHECK";
  const link = (target: number, label: string) => <button type="button" className="cy-erp-item-link" onClick={() => onOpen(target)}>{label}</button>;
  const rows: SheetRow[] = data ? [
    { columns: "2fr 1fr 1fr 1fr", cells: [{ label: "客戶", view: [data.customerNo, data.customerName].filter(Boolean).join(" ") }, { label: "方式", view: paymentMethodLabel(data.method) },
      { label: "金額", view: erpMoney(data.amount) }, { label: isTransfer ? "匯款日期" : "收款日期", view: formatDate(data.receivedDate) }] },
    ...(isCheck ? [{ columns: "2fr 1fr 1fr 1fr", cells: [{ label: "支票號碼", view: data.checkNo }, { label: "銀行", view: data.bank }, { label: "分行", view: data.branch }, { label: "到期日", view: data.dueDate ? formatDate(data.dueDate) : "" }] }] : []),
    { columns: "minmax(0,1fr) minmax(0,1fr)", cells: [{ label: "結帳單號", view: data.billNo }, { label: "收款單號", view: data.receiptNo }] },
    { columns: isTransfer ? "1fr 1fr 1fr" : "1fr 1fr", cells: [...(isTransfer ? [{ label: "帳號末五碼", view: data.accountTail }] : []),
      { label: "業務", view: data.createdByName }, { label: "目前未收款", view: data.customerUnpaid === null ? "" : erpMoney(data.customerUnpaid) }] },
    ...(receiptDifference(data.amount, data.bills) || data.unsettled !== null ? [{ columns: "1fr 1fr", cells: [{ label: "差額", view: differenceText(receiptDifference(data.amount, data.bills), data.differenceAs) },
      { label: "ERP 還沒沖帳", view: data.unsettled === null ? "" : erpMoney(data.unsettled) }] }] : []),
    ...(data.replaces ? [{ columns: "minmax(0,1fr) minmax(0,1fr)", cells: [{ label: "補收的跳票", view: link(data.replaces.id, data.replaces.checkNo || "查看原票") }, { label: "原票收款單號", view: data.replaces.receiptNo }] }] : []),
    ...(data.replacedBy ? [{ columns: "minmax(0,1fr)", cells: [{ label: "補收方式", view: link(data.replacedBy.id, `${paymentMethodLabel(data.replacedBy.method)}（查看通知）`) }] }] : []),
    { columns: "minmax(0,1fr)", cells: [{ label: "備註", view: data.note }] },
  ] : [];
  return <Dialog open size="medium" title="收款通知" onClose={onClose}>
    {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : null}
    {!data ? error ? null : <Loading /> : <div className="cy-finance-detail">
      <ReceiptStatusChips row={data} />
      <RecordSheet label="收款通知" editing={false} rows={rows} />
      {data.photoId ? photo ? <img src={photo} alt="收款通知照片" /> : <Loading inline /> : null}
      <ListTable label="往來紀錄" minWidth={0} className="cy-finance-events" widths={compact ? [98, 70, undefined] : [150, 84, undefined]} heads={["時間", "人員", "內容"].map(head => ({ key: head, label: head }))}>
        <tbody>{data.events.map(event => <tr key={event.id}><td>{formatDateTime(event.at)}</td><td>{event.by}</td>
          <td className="cy-finance-body"><strong>{EVENT_LABELS[event.action] ?? event.action}</strong>{event.body ? "　" + event.body : null}</td></tr>)}</tbody></ListTable>
    </div>}
  </Dialog>;
}
