import { useEffect, useState } from "react";
import { paymentMethodLabel, type ReceiptDetail, type ReceiptNotice } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDate, formatDateTime } from "../../../ui/foundation/format";
import { Dialog } from "../../../ui/overlays/Dialog";
import { loadReceipt, loadReceiptPhoto, markReceiptSeen } from "../../api/finance-client";
import { EVENT_LABELS, ReceiptStatusChips } from "./receipt-actions";

/** 一筆收款通知的完整內容、照片與往來紀錄；業務點開就算看過會計的提醒。 */
export function ReceiptDetailDialog({ row, onClose, onSeen }: { row: ReceiptNotice; onClose: () => void; onSeen: () => void }) {
  const [data, setData] = useState<ReceiptDetail | null>(null), [photo, setPhoto] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true, url: string | null = null;
    const fail = (reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "收款通知載入失敗"); };
    loadReceipt(row.id).then(next => {
      if (!active) return;
      setData(next);
      if (next.unread) void markReceiptSeen(row.id).then(() => { if (active) onSeen(); }).catch(() => undefined);
      if (next.photoId) loadReceiptPhoto(row.id).then(value => { url = value; if (active) setPhoto(value); else URL.revokeObjectURL(value); }).catch(fail);
    }).catch(fail);
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const facts: [string, string][] = data ? ([
    ["客戶", [data.customerNo, data.customerName].filter(Boolean).join(" ")], ["方式", paymentMethodLabel(data.method)], ["金額", erpMoney(data.amount)],
    [data.method === "TRANSFER" ? "匯款日期" : "收款日期", formatDate(data.receivedDate)], ["帳號末五碼", data.accountTail], ["票號", data.checkNo], ["銀行", data.bank],
    ["到期日", data.dueDate ? formatDate(data.dueDate) : ""], ["結帳單號", data.billNo], ["業務", data.createdByName],
    ["目前未收款", data.customerUnpaid === null ? "" : erpMoney(data.customerUnpaid)], ["備註", data.note],
  ] as [string, string][]).filter(([, value]) => value) : [];
  return <Dialog open size="medium" title="收款通知" onClose={onClose}>
    {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : null}
    {!data ? error ? null : <Loading /> : <div className="cy-finance-detail">
      <ReceiptStatusChips row={data} />
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {data.photoId ? photo ? <img src={photo} alt="收款通知照片" /> : <Loading inline /> : null}
      <table className="cy-op-table cy-finance-events" aria-label="往來紀錄"><thead><tr><th>時間</th><th>人員</th><th>內容</th></tr></thead>
        <tbody>{data.events.map(event => <tr key={event.id}><td>{formatDateTime(event.at)}</td><td>{event.by}</td>
          <td className="cy-finance-body"><strong>{EVENT_LABELS[event.action] ?? event.action}</strong>{event.body ? "　" + event.body : null}</td></tr>)}</tbody></table>
    </div>}
  </Dialog>;
}
