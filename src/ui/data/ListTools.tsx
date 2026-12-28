import {SearchInput} from "../forms/SearchInput";
import type { ReactNode } from "react";
import { Loading } from "../feedback/Loading";
import "./list-tools.css";

/**
 * 左側清單上方的工具區（使用者 2026-12-27）：固定兩列、三等分；左邊篩選、右邊「全部」切換，按鈕同高、上下對齊，電腦與手機同一種排法。
 * 第一列 新增（一格）＋搜尋（兩格）；沒有新增時搜尋佔滿。第二列最多兩顆篩選（`children`，各一格）＋筆數。
 * 要放哪些篩選由各模組決定，超過兩顆就收進 `FilterMenu`；位置、大小、字級只由 list-tools.css 決定。
 */
export function ListTools({ create, search, children, count, hasMore = false, loading = false, wide = false, extra }: {
  create?: { label: string; onClick: () => void; disabled?: boolean };
  search: { value: string; onChange: (value: string) => void; label: string; placeholder: string;
    /** 搜尋會向資料庫查：停頓一下才搜（見 SearchInput）。只在畫面上篩選的清單不給。 */ wait?: boolean };
  children?: ReactNode; count: number; hasMore?: boolean; loading?: boolean;
  /** 整頁寬的表格：電腦排成一列；手機仍是兩列。 */ wide?: boolean;
  /** 跟在筆數旁的次要操作（例：列印設定）。 */ extra?: ReactNode;
}) {
  return <div className={"cy-list-tools" + (wide ? " is-wide" : "")}>
    {create ? <button type="button" className="cy-op-button primary" disabled={create.disabled} onClick={create.onClick}>{create.label}</button> : null}
    <SearchInput className={"cy-list-search" + (create ? "" : " is-full")} aria-label={search.label} placeholder={search.placeholder}
      value={search.value} onChange={search.onChange} wait={search.wait} />
    {children}
    <div className="cy-list-count" data-extra={extra ? true : undefined} title={hasMore ? `已載入 ${count} 筆，往下捲會繼續載入` : undefined}>{loading ? <Loading inline /> : `共 ${count.toLocaleString("en-US")}${hasMore ? "+" : ""} 筆`}{extra}</div>
  </div>;
}

/** 按一下換下一個選項的按鈕（例：全部客戶 → 有客戶代號 → 無客戶代號）；下方小點表示目前是第幾個，不是第一個時變藍。 */
export function CycleButton<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  const at = Math.max(0, options.findIndex(option => option.value === value)), next = options[(at + 1) % options.length]!;
  return <button type="button" className={"cy-op-input cy-list-tool cy-cycle-button" + (at ? " is-on" : "")}
    aria-label={`${label}：${options[at]!.label}，按一下改為${next.label}`} title={"按一下改為" + next.label} onClick={() => onChange(next.value)}>
    <span>{options[at]!.label}</span>
    <span className="cy-cycle-dots" aria-hidden="true">{options.map((option, index) => <i key={option.value} data-on={index === at || undefined} />)}</span>
  </button>;
}
