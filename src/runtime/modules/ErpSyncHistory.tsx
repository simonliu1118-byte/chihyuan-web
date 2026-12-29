import type { ReactNode } from "react";
import { CompactTable } from "../../ui/data/CompactTable";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { formatDateTime } from "../../ui/foundation/format";
import { StatusChip } from "../../ui/primitives/StatusChip";

const STATUS = { running: "同步中", succeeded: "完成", failed: "失敗" } as const;
const TONE = { running: "info", succeeded: "success", failed: "danger" } as const;
export interface SyncHistoryRow { id: string; startedAt: string; kind: string; manual: boolean; status: keyof typeof STATUS; result: ReactNode }

/** 「最近紀錄」：商品、客戶、供應商的 ERP 同步共用同一張表（V0.35.3）。 */
export function ErpSyncHistory({ rows }: { rows: readonly SyncHistoryRow[] }) {
  const compact = useCompactLayout();
  if (!rows.length) return null;
  const kind = (row: SyncHistoryRow) => row.kind + (row.manual ? "（手動）" : "");
  const chip = (row: SyncHistoryRow) => <StatusChip tone={TONE[row.status]}>{STATUS[row.status]}</StatusChip>;
  return <details className="cy-item-sync-history">
    <summary>最近紀錄（{rows.length}）</summary>
    {compact ? <CompactTable label="最近同步紀錄" empty="尚無紀錄。" columns={[{ key: "at", label: "時間", width: 128 }, { key: "kind", label: "種類" }, { key: "status", label: "狀態", width: 64, align: "center" }]}
      rows={rows.map(row => ({ key: row.id, label: formatDateTime(row.startedAt), cells: { at: formatDateTime(row.startedAt), kind: kind(row), status: chip(row) },
        actions: <span className="cy-ct-note">{row.result}</span> }))} />
      : <div className="cy-op-table-wrap"><table className="cy-op-table cy-sync-history-table" aria-label="最近同步紀錄">
        <colgroup><col style={{ width: 140 }} /><col style={{ width: 124 }} /><col style={{ width: 66 }} /><col /></colgroup>
        <thead><tr><th>時間</th><th>種類</th><th>狀態</th><th>結果</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}><td className="cy-nowrap">{formatDateTime(row.startedAt)}</td><td>{kind(row)}</td><td>{chip(row)}</td><td>{row.result}</td></tr>)}</tbody>
      </table></div>}
  </details>;
}
