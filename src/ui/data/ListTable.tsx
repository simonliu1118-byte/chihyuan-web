import type { ReactNode } from "react";

/**
 * 電腦版的作業清單表格（使用者 2026-12-29：財務要跟門市、叫貨的清單一樣）：外框、格線、斑馬紋、列高都在 app.css，
 * 模組只給欄寬、欄名和列。手機用 CompactTable。
 * 儲存格 class：`is-center` 置中、`cy-num` 金額數量靠右；列 class：`is-danger` 整列警示、`cy-list-detail` 展開的明細。
 */
export function ListTable({ label, widths, minWidth, heads, className = "", children }: {
  label: string;
  /** 每欄寬度（px）；空的欄位平分剩下的寬度。 */
  widths: readonly (number | undefined)[];
  minWidth: number;
  heads: readonly { key: string; label: ReactNode; align?: "center" | "right"; ariaLabel?: string }[];
  className?: string;
  children: ReactNode;
}) {
  return <div className="cy-ordering-grid-scroll"><table className={["cy-ordering-grid cy-list-table", className].filter(Boolean).join(" ")} aria-label={label} style={{ minWidth }}>
    <colgroup>{widths.map((width, index) => <col key={index} style={width ? { width } : undefined} />)}</colgroup>
    <thead><tr>{heads.map(head => <th key={head.key} scope="col" aria-label={head.ariaLabel} className={head.align === "center" ? "is-center" : head.align === "right" ? "cy-num" : undefined}>{head.label}</th>)}</tr></thead>
    {children}
  </table></div>;
}
