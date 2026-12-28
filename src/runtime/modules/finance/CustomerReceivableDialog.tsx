import { useEffect, useState } from "react";
import type { ReceivableList } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDateTime } from "../../../ui/foundation/format";
import { Dialog } from "../../../ui/overlays/Dialog";
import { loadCustomerReceivables } from "../../api/finance-client";
import { ReceivableBills } from "./ReceivableBills";
import "../erp-item-query.css";
import "./finance.css";

/** 客戶頁的「未收款」：和財務－未收款讀同一份資料，不另外查 ERP。 */
export function CustomerReceivableDialog({ code, name, onClose }: { code: string; name: string; onClose: () => void }) {
  const [data, setData] = useState<ReceivableList | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadCustomerReceivables(code, controller.signal).then(setData)
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "未收款載入失敗"); });
    return () => controller.abort();
  }, [code]);
  const customer = data?.customers[0];
  return <Dialog open size="xlarge" title={`未收款 — ${name}`} onClose={onClose}>
    {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : !data ? <Loading /> : <div className="cy-erp-receivable-detail">
      <p className="cy-finance-total">{!data.sync.fetchedAt ? "還沒有從 ERP 讀入未收款。" : <>
        {customer ? <>未收 <strong>{erpMoney(customer.unpaid)}</strong>（{customer.bills.length} 張結帳單）</> : "沒有未收款。"}
        <span>ERP 資料 {formatDateTime(data.sync.fetchedAt)}</span></>}</p>
      {customer ? <ReceivableBills code={code} bills={customer.bills} /> : null}
    </div>}
  </Dialog>;
}
