import type { ReactNode } from "react";
import { behindSyncTime, type ErpBehindSync } from "../../../shared/erp-item-query";
import { OverflowMenu, type OverflowItem } from "../mobile/OverflowMenu";

/**
 * 明細標題列右側的按鈕，全站同一個順序（使用者 2026-12-30）：ERP操作 │ 查看（匯出、附件）│ 刪除／作廢 → 修改 → 下一步。
 * 修改紀錄最少用，不放這裡，放最下方的 `RecordMeta`。沒有的組不顯示，組與組之間一條分隔線。主色只給一顆，放 children 的最後。
 */
export function RecordActions({ erp, view, danger, children, className = "" }: {
  erp?: ReactNode; view?: ReactNode; danger?: ReactNode; children?: ReactNode; className?: string;
}) {
  return <div className={("cy-record-actions " + className).trim()}>
    <div className="cy-record-group">{erp}</div>
    <div className="cy-record-group">{view}</div>
    <div className="cy-record-group">{danger}{children}</div>
  </div>;
}

/**
 * 「ERP操作 ▾」：會叫公司電腦向 ERP 查資料的功能都收在這裡，第一下只打開選單，不會誤觸（使用者 2026-12-30）。
 * 名稱固定用「立即同步」和「查…」；網站自己的功能不放進來。
 */
export function ErpMenu({ items, busy = false, disabled = false, behind = null }: {
  items: readonly OverflowItem[]; busy?: boolean; disabled?: boolean; /** 排在全量同步後面時，按鈕上寫預計幾點輪到。 */ behind?: ErpBehindSync | null;
}) {
  return <OverflowMenu label="ERP操作" triggerText={busy ? behind ? `排隊中，約 ${behindSyncTime(behind)}` : "同步中…" : "ERP操作"} triggerClassName="cy-op-button" busy={busy} disabled={disabled || busy} items={items} />;
}

/** 明細最下方一行：「最後修改：時間 · 人」和「查看修改紀錄」按鈕（使用者 2026-12-30）。 */
export function RecordMeta({ children, onHistory, disabled, historyLabel = "查看修改紀錄" }: { children?: ReactNode; onHistory?: () => void; disabled?: boolean; historyLabel?: string }) {
  return <div className="cy-record-meta">{children ? <span>{children}</span> : null}
    {onHistory ? <button type="button" className="cy-op-button compact" disabled={disabled} onClick={onHistory}>{historyLabel}</button> : null}</div>;
}
