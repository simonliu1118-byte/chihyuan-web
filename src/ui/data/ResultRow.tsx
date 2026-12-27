import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icons } from "../actions/icons";
import { StatusLight, type StatusLightTone } from "../primitives/StatusLight";
import { categoryLines } from "./category-lines";
import "./result-row.css";

/** 開頭欄位的種類決定固定寬度，同一清單的名稱才會從同一個位置開始。 */
export type ResultLeadKind = "date" | "item" | "customer" | "employee";

/** 量測只在寬度改變或內容改變時進行：先全部還原，再一次讀取，最後一次寫入。 */
let observer: ResizeObserver | null = null;
function fitNames(entries: readonly ResizeObserverEntry[]) {
  const names = entries.map((entry) => entry.target as HTMLElement);
  for (const name of names) name.classList.remove("is-long");
  const long = names.filter((name) => name.scrollWidth > name.clientWidth);
  for (const name of long) name.classList.add("is-long");
}

function isPair(value: unknown): value is readonly [ReactNode, ReactNode] { return Array.isArray(value) && value.length === 2; }

/** 名稱最後三個字不拆開，縮成兩行時第二行至少三個字。 */
function keepTail(text: string): ReactNode {
  const chars = Array.from(text);
  return chars.length > 3 ? <>{chars.slice(0, -3).join("")}<span className="cy-result-tail">{chars.slice(-3).join("")}</span></> : text;
}

/**
 * 全系統左側清單的一列，電腦與手機共用（使用者 2026-12-26：各模組清單外觀一致）。
 * 日期／編號 `lead` → 名稱 `name`（前面可放 ERP 品名自帶的標籤 `nameTag`，自成一欄、垂直置中，名稱第二行不會跑到標籤下面）→ 補充 `extra` → 右欄 `status` 標籤或 `category` 灰字。
 * `extra` 給兩個值時上下疊放（11px）；`person` 表示名稱是人名，寬度固定；`sub` 是第二行（只有瑕疵使用）。
 * 分類放不下一行時分兩行，上多下少（`categoryLines`）。
 * 客戶清單（使用者 2026-12-27）：最左邊 `light` 狀態燈號，名稱後 `box` 方框短字（地區，寬度固定），右欄分類；欄距較緊。
 * `attention` 表示有資料要補，編號與名稱用橘字，不另外加標籤。
 * 名稱太長先縮小成兩行，再不夠才刪節號。字級、顏色、列高、欄寬只由 result-row.css 決定，模組不得另外覆寫。
 */
export function ResultRow({ lead, leadKind = "date", name, nameTag, person = false, extra, extraTitle, status, category, light, box, boxTitle, attention = false, tight = false, sub, selected = false, onClick }: {
  lead?: string | null; leadKind?: ResultLeadKind; name: string; nameTag?: ReactNode; person?: boolean;
  extra?: ReactNode | readonly [ReactNode, ReactNode]; extraTitle?: string;
  status?: ReactNode; category?: string | null; light?: { tone: StatusLightTone; label: string } | null; box?: string | null; boxTitle?: string; attention?: boolean; tight?: boolean; sub?: readonly [string, string];
  selected?: boolean; onClick: () => void;
}) {
  const nameRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = nameRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const current = observer ??= new ResizeObserver(fitNames);
    current.observe(node);
    return () => current.unobserve(node);
  }, [name]);
  const stacked = isPair(extra) ? extra : null;
  const className = ["cy-result-row", `lead-${leadKind}`, person ? "is-person" : "", sub ? "has-sub" : "", light !== undefined ? "has-light" : "", attention ? "needs-fix" : "", selected ? "active" : ""].filter(Boolean).join(" ");
  return <button type="button" className={className} aria-current={selected ? "true" : undefined} onClick={onClick}>
    {light !== undefined ? <span className="cy-result-light">{light ? <StatusLight tone={light.tone} label={light.label} /> : null}</span> : null}
    <span className="cy-result-body">
      {lead != null ? <span className="cy-result-lead">{lead}</span> : null}
      {nameTag ? <span className="cy-result-tag">{nameTag}</span> : null}
      <strong ref={nameRef} className="cy-result-name" title={[lead, name].filter(Boolean).join(" ") + (attention ? "（資料待補）" : "")}>{keepTail(name)}</strong>
      {extra != null ? <span className={"cy-result-extra" + (stacked ? " is-stacked" : "")} title={extraTitle}>
        {stacked ? <><span>{stacked[0]}</span><span>{stacked[1]}</span></> : extra}</span> : null}
      {box !== undefined ? <span className="cy-result-box" title={boxTitle}>{box ? <span>{box}</span> : null}</span> : null}
      {sub ? <><span className="cy-result-lead cy-result-sub">{sub[0]}</span><span className="cy-result-sub" title={sub.join(" ")}>{sub[1]}</span></> : null}
    </span>
    <span className={"cy-result-side" + (tight ? " is-tight" : "")}>{status ?? (category ? <span className="cy-result-category" title={category}>{categoryLines(category, light !== undefined ? 50 : undefined).map((line) => <span key={line}>{line}</span>)}</span> : null)}</span>
    <span className="cy-result-chevron" aria-hidden="true">{Icons.chevronRight}</span>
  </button>;
}
