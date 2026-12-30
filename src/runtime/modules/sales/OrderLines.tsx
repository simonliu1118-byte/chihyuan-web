import type { ReactNode } from "react";
import { erpMoney, erpNumber } from "../../../../shared/erp-sales-links";
import { showQuantity, typedPrices, type SalesOrderDetail } from "../../../../shared/sales-work-order";
import { CompactTable } from "../../../ui/data/CompactTable";
import { ListTable } from "../../../ui/data/ListTable";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { StatusChip } from "../../../ui/primitives/StatusChip";

const Short = ({ show }: { show: boolean }) => show ? <StatusChip tone="warning">庫存不足</StatusChip> : null;
type Column = [label: string, width: number | undefined, align?: "center" | "right"];
interface Line { no: string; name: string; quantity: string; gift: string; unit: string; price: ReactNode; amount: string; last: string; short: boolean }

/** 明細：還沒進 ERP 顯示業務打的內容，讀回之後顯示 ERP 的單價、金額與批號。`prices` 是正在改的單價。 */
export function OrderLines({ order, prices, onPrice }: { order: SalesOrderDetail; prices?: readonly string[] | null; onPrice?: (line: number, value: string) => void }) {
  const compact = useCompactLayout(), { erp } = order, typed = order.lines ?? [], short = new Set(typed.filter(line => line.short).map(line => line.itemNo));
  const filled = erp ? typedPrices(typed, erp) : [], tax = order.priceTax ? `單價（${order.priceTax}）` : "單價";
  const lines: Line[] = erp ? erp.lines.map((line, index) => ({
    no: line.itemCode, name: line.itemName, quantity: showQuantity(erpNumber(line.quantity)), gift: erpNumber(line.giftQuantity) ? showQuantity(erpNumber(line.giftQuantity)) : "", unit: line.unit,
    price: prices ? <input className="cy-sheet-input cy-order-number-cell" inputMode="decimal" aria-label={line.itemName + " 單價"} value={prices[index] ?? ""} data-enter-advance="true" onChange={event => onPrice?.(index, event.target.value.replace(/[^\d.]/g, ""))} />
      : <>{erpMoney(line.unitPrice)}{filled[index] != null ? <small className="cy-finance-old">你填 {erpMoney(filled[index]!)}</small> : null}</>,
    amount: erpMoney(line.amount), last: line.batch, short: short.has(line.itemCode.trim()),
  })) : typed.map(line => ({ no: line.itemNo, name: line.name, quantity: showQuantity(line.quantity), gift: line.gift ? showQuantity(line.gift) : "", unit: line.unit,
    price: line.price === null ? "" : erpMoney(line.price), amount: "", last: line.stock === null ? "" : showQuantity(line.stock), short: line.short }));
  const totals = erp ? [["未稅", erp.amount], ["稅額", erp.tax], ["合計", erp.total]] as const : [], lastLabel = erp ? "批號" : "庫存", priceLabel = erp ? tax : `特殊${tax}`;
  if (compact) return <CompactTable label="明細" columns={[{ key: "name", label: "品名" }, { key: "quantity", label: "數量", width: 62, align: "right" }, { key: "price", label: erp ? "單價" : "特殊單價", width: prices ? 88 : 76, align: "right" },
    ...(erp ? [{ key: "amount", label: "金額", width: 70, align: "right" as const }] : [{ key: "last", label: "庫存", width: 58, align: "right" as const }])]}
    rows={lines.map((line, index) => ({ key: index, label: line.name, cells: { name: <>{line.name}{line.short ? <div><Short show /></div> : null}</>, quantity: <>{line.quantity} {line.unit}{line.gift ? <small className="cy-finance-sub">贈 {line.gift}</small> : null}</>,
      price: line.price, amount: line.amount, last: line.last }, details: [{ label: "品號", value: line.no }, ...(erp ? [{ label: "批號", value: line.last }] : [])] }))}
    summary={totals.map(([label, value]) => ({ key: label, label, value: erpMoney(value), total: label === "合計" }))} />;
  const columns: Column[] = [["項次", 42, "center"], ["品號", 90], ["品名", undefined], ["數量", 64, "right"], ["贈品量", 64, "right"], ["單位", 52], [priceLabel, erp ? 112 : 124, "right"], ...(erp ? [["金額", 92, "right"] as Column] : []), [lastLabel, erp ? 104 : 72, erp ? undefined : "right"]];
  return <><ListTable label="明細" className="cy-finance-bills" minWidth={680} widths={columns.map(column => column[1])} heads={columns.map(([label, , align]) => ({ key: label, label, align }))}>
    <tbody>{lines.map((line, index) => <tr key={index}><td className="is-center">{index + 1}</td><td>{line.no}</td><td className="is-wrap">{line.name} <Short show={line.short} /></td><td className="cy-num">{line.quantity}</td><td className="cy-num">{line.gift || "—"}</td>
      <td>{line.unit}</td><td className="cy-num">{line.price || "ERP 帶入"}</td>{erp ? <td className="cy-num">{line.amount}</td> : null}<td className={erp ? undefined : "cy-num"}>{line.last || "—"}</td></tr>)}</tbody></ListTable>
    {totals.length ? <p className="cy-finance-total cy-order-total">{totals.map(([label, value]) => <span key={label}>{label} {label === "合計" ? <strong>{erpMoney(value)}</strong> : erpMoney(value)}</span>)}</p> : null}</>;
}
