import type { ReactNode } from "react";
import { Icons } from "../actions/icons";
import "./result-row.css";

/**
 * 全系統左側清單的一列（使用者 2026-12-26：各模組清單外觀一致）。
 * 編號／日期（一般粗細）→ 名稱（粗體）→ 外框標籤，右側固定為補充資料 `meta` 再接狀態 `status`；一行放不下才用第二行 `sub`。
 * 字級與顏色只由 result-row.css 決定，模組不得另外覆寫。
 */
export function ResultRow({ no, name, tag, meta, status, sub, label, selected = false, chevron = false, onClick }: {
  no?: ReactNode; name: ReactNode; tag?: ReactNode; meta?: ReactNode; status?: ReactNode; sub?: ReactNode;
  label?: string; selected?: boolean; chevron?: boolean; onClick: () => void;
}) {
  const title = label ?? [no, name].filter((value) => typeof value === "string" && value).join(" ");
  return <button type="button" className={`cy-result-row ${selected ? "active" : ""}`} aria-label={label} aria-current={selected ? "true" : undefined} onClick={onClick}>
    <span className="cy-result-body">
      <span className="cy-result-main">
        <strong title={title || undefined}>{no ? <span className="cy-result-no">{no}</span> : null}{name}</strong>
        {tag}
      </span>
      {sub ? <span className="cy-result-sub">{sub}</span> : null}
    </span>
    {meta ? <span className="cy-result-meta">{meta}</span> : null}
    {status ? <span className="cy-result-status">{status}</span> : null}
    {chevron ? <span className="cy-list-row-chevron" aria-hidden="true">{Icons.chevronRight}</span> : null}
  </button>;
}

/**
 * Square, outlined, unfilled tag (store name). Deliberately unlike the filled rounded status pill so the two are never
 * confused. Long text truncates with an ellipsis; the full text is the tooltip.
 */
export function OutlineTag({ children }: { children: string }) {
  return <span className="cy-outline-tag" title={children}>{children}</span>;
}
