import { ReactNode, useRef, useState } from "react";
import { ErpQueryRows } from "./ErpQueryRows";

/** Column widths of the order lines; 品名 and 規格 share the rest and wrap, amounts and codes stay on one line. */
const LINE_WIDTHS: Readonly<Record<string, string>> = {
  序號: "38px", 品號: "66px", 數量: "46px", 驗收數量: "46px", 驗退數量: "46px", 單位: "38px", 單價: "66px", 金額: "82px",
  類型: "50px", "贈/備品量": "50px", 庫別: "98px", 批號: "84px", 驗收日期: "86px", 採購單號: "130px", 備註: "76px", 原銷貨單: "124px", 原進貨單: "124px",
};

/**
 * One order's lines. Every column always shows, empty ones as 「—」 (user 2026-12-29: 資料不能減少), except the
 * last one, 原銷貨單／原進貨單: only a 銷退單／退貨單 has it, so the others leave it out when it is empty.
 */
export function ErpOrderLines({ label, isReturn, columns: allColumns, phone, numeric, rows: allRows }: {
  label: string; isReturn: boolean; columns: readonly string[]; phone: readonly string[]; numeric: readonly string[]; rows: readonly (readonly string[])[];
}) {
  const last = allColumns.length - 1;
  const full = isReturn || allRows.some(row => row[last]);
  const columns = full ? allColumns : allColumns.slice(0, last);
  const rows = full ? allRows : allRows.map(row => row.slice(0, last));
  const at = (names: readonly string[]) => names.map(name => columns.indexOf(name));
  return <ErpQueryRows label={label} columns={columns} tableMode="shared" columnWidths={columns.map(name => LINE_WIDTHS[name] ?? "auto")}
    numericColumns={at(numeric)} phoneColumns={at(phone)} phoneEmptyDetails rows={rows} />;
}

/**
 * The 銷貨銷退單／進貨退貨單 list (user 2026-10-19: cards were too sparse for customers with many
 * orders): one compact row per order under a column header, each row opening to its details, and
 * one button that opens or closes the whole list. The rows are the callers' own <details>.
 */
export function ErpOrderList({ title, columns, children }: { title: ReactNode; columns: readonly string[]; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  const [allOpen, setAllOpen] = useState(false);
  const setAll = (open: boolean) => {
    setAllOpen(open);
    list.current?.querySelectorAll<HTMLDetailsElement>(":scope > details").forEach(row => { row.open = open; });
  };
  return <>
    <div className="cy-erp-orders-tools">
      <h3>{title}</h3>
      <button type="button" className="cy-op-button" onClick={() => setAll(!allOpen)}>{allOpen ? "全部收合" : "全部展開"}</button>
    </div>
    <div className="cy-erp-orders" ref={list}>
      <div className="cy-erp-orders-head" aria-hidden="true">{columns.map(c => <span key={c}>{c}</span>)}</div>
      {children}
    </div>
  </>;
}
