import { ReactNode, useRef, useState } from "react";
import { ErpQueryRows } from "./ErpQueryRows";

/** One order's lines: a column with nothing in any line is left out, so the rest fit without wrapping. */
export function ErpOrderLines({ label, columns, phone, numeric, rows }: {
  label: string; columns: readonly string[]; phone: readonly string[]; numeric: readonly string[]; rows: readonly (readonly string[])[];
}) {
  const kept = columns.map((name, i) => ({ name, i })).filter(c => phone.includes(c.name) || rows.some(row => row[c.i] && row[c.i] !== "0"));
  const at = (names: readonly string[]) => names.map(name => kept.findIndex(c => c.name === name)).filter(i => i >= 0);
  return <ErpQueryRows label={label} columns={kept.map(c => c.name)} tableMode="shared" numericColumns={at(numeric)} phoneColumns={at(phone)}
    rows={rows.map(row => kept.map(c => row[c.i]))} />;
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
