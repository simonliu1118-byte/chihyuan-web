import { useState } from "react";
import { parseErpOrderNo } from "../../../../shared/erp-name-search";
import type { ErpReceivableBill } from "../../../../shared/erp-item-query";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { ListTable } from "../../../ui/data/ListTable";
import { formatDate } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { ErpOrderDialog } from "../ErpOrderDialog";
import { ErpQueryRows } from "../ErpQueryRows";

const COLUMNS = ["結帳單號", "日期", "業務員", "發票號碼", "應收帳款", "應收稅額", "未收帳款", "憑證"];
const WIDTHS = [148, 88, 112, 96, 82, 72, 82, undefined];

/** 一位客戶的結帳單；憑證可點開看銷貨單內容。財務頁與客戶頁共用。 */
export function ReceivableBills({ code, bills }: { code: string; bills: readonly ErpReceivableBill[] }) {
  const compact = useCompactLayout();
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const voucherLink = (no: string) => { const orderNo = parseErpOrderNo(no); return orderNo ? <button type="button" className="cy-erp-item-link" onClick={() => setOpenOrder(orderNo)}>{no}</button> : no; };
  const values = (b: ErpReceivableBill) => [b.billNo, formatDate(b.date), [b.salespersonCode, b.salespersonName].filter(Boolean).join(" "), b.invoiceNo, erpMoney(b.receivable), erpMoney(b.receivableTax), erpMoney(b.unpaid)];
  const money = (index: number) => index >= 4 && index <= 6;
  return <>
    {compact ? <ErpQueryRows label={code + " 結帳單"} columns={COLUMNS} phoneColumns={[0, 6, 7]} tableMode="shared" numericColumns={[4, 5, 6]}
      phoneDetails={row => bills[row].vouchers.map(v => ({ label: "憑證", wide: true, value: v.voucherNo + "　" + formatDate(v.date) + "　" + erpMoney(v.amount) }))}
      rows={bills.map(b => [...values(b), b.vouchers.map(v => v.voucherNo).join("\n")])}
      cell={(row, column) => column !== 7 ? undefined : <span className="cy-erp-vouchers">{bills[row].vouchers.map(v => <span key={v.voucherNo}>{voucherLink(v.voucherNo)}</span>)}</span>} />
      : <ListTable label={code + " 結帳單"} minWidth={820} className="cy-finance-bills" widths={WIDTHS} heads={COLUMNS.map((label, index) => ({ key: label, label, align: money(index) ? "right" : undefined }))}>
        <tbody>{bills.map(b => <tr key={b.billNo}>{values(b).map((value, index) => <td key={index} className={money(index) ? "cy-num" : undefined}>{index === 6 ? <strong>{value}</strong> : value || "—"}</td>)}
          <td>{b.vouchers.map(v => <div key={v.voucherNo} className="cy-finance-voucher">{voucherLink(v.voucherNo)}<small>{formatDate(v.date)}　{erpMoney(v.amount)}</small></div>)}</td></tr>)}</tbody>
      </ListTable>}
    {openOrder ? <ErpOrderDialog key={openOrder} orderNo={openOrder} onClose={() => setOpenOrder(null)} /> : null}
  </>;
}
