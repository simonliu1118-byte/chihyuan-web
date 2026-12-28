import { useState } from "react";
import { parseErpOrderNo } from "../../../../shared/erp-name-search";
import type { ErpReceivableBill } from "../../../../shared/erp-item-query";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { formatDate } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { ErpOrderDialog } from "../ErpOrderDialog";
import { ErpQueryRows } from "../ErpQueryRows";

const COLUMNS = ["結帳單號", "日期", "業務員", "發票號碼", "應收帳款", "應收稅額", "未收帳款", "憑證"];
const WIDTHS = ["165px", "100px", "120px", "110px", "100px", "90px", "100px", "auto"];

/** 一位客戶的結帳單；憑證可點開看銷貨單內容。財務頁與客戶頁共用。 */
export function ReceivableBills({ code, bills }: { code: string; bills: readonly ErpReceivableBill[] }) {
  const compact = useCompactLayout();
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  return <>
    <ErpQueryRows label={code + " 結帳單"} columns={COLUMNS} phoneColumns={[0, 6, 7]} tableMode="shared" columnWidths={WIDTHS} numericColumns={[4, 5, 6]}
      phoneDetails={row => bills[row].vouchers.map(v => ({ label: "憑證", wide: true, value: v.voucherNo + "　" + formatDate(v.date) + "　" + erpMoney(v.amount) }))}
      rows={bills.map(b => [b.billNo, formatDate(b.date), [b.salespersonCode, b.salespersonName].filter(Boolean).join(" "), b.invoiceNo,
        erpMoney(b.receivable), erpMoney(b.receivableTax), erpMoney(b.unpaid), b.vouchers.map(v => v.voucherNo).join("\n")])}
      cell={(row, column) => column !== 7 ? undefined : <span className="cy-erp-vouchers">{bills[row].vouchers.map(v => {
        const orderNo = parseErpOrderNo(v.voucherNo);
        return <span key={v.voucherNo}>
          {orderNo ? <button type="button" className="cy-erp-item-link" onClick={() => setOpenOrder(orderNo)}>{v.voucherNo}</button> : v.voucherNo}
          {compact ? null : <span className="cy-erp-voucher-meta">（{formatDate(v.date)} {erpMoney(v.amount)}）</span>}
        </span>; })}</span>} />
    {openOrder ? <ErpOrderDialog key={openOrder} orderNo={openOrder} onClose={() => setOpenOrder(null)} /> : null}
  </>;
}
