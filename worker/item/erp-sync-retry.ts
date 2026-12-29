/**
 * ERP 主檔同步（商品、客戶、供應商）讀到不可信的「查無資料」（使用者 2026-12-29：白天手動同步，ERP 幾秒就回查無，
 * 217 個還在 ERP 的商品被標成已刪除）。
 * - 一段範圍不可能整段沒有資料：接續頁從上一頁最後一個代號（含）開始，第一頁是全部。
 * - 用代號複查時多帶一個這次確定讀到的代號（control）；連它都沒回來，這次的「查無」就不算數。
 * 隔幾分鐘重問同一批，連續都讀不到就停止這次同步，不標任何一筆。
 */
export const SYNC_READ_ATTEMPTS = 3;
export const SYNC_RETRY_WAIT_MS = 5*60000;
export const SYNC_UNREADABLE = `ERP 連續 ${SYNC_READ_ATTEMPTS} 次回覆查無資料，已停止這次同步；沒有把任何一筆標成 ERP 已刪除`;

export function untrustedRead(targetJson: string|null, returned: readonly string[]): boolean {
  if (!returned.length) return true;
  const control = (JSON.parse(targetJson ?? "{}") as { control?: string }).control;
  return control !== undefined && !returned.some(code => code.toUpperCase() === control.toUpperCase());
}

/** 重問同一批；已問滿次數時回傳 null。目前這一筆在資料庫裡還是 RUNNING，所以一起算進次數。 */
export async function retryRead(db: D1Database, run: string, targetJson: string|null, now: string): Promise<D1PreparedStatement|null> {
  const asked = await db.prepare("SELECT COUNT(*) n FROM erp_item_queries WHERE item_sync_run_id=?1 AND keyword=?2").bind(run, targetJson).first<{ n: number }>();
  if ((asked?.n ?? 0) >= SYNC_READ_ATTEMPTS) return null;
  const at = Date.parse(now) + SYNC_RETRY_WAIT_MS;
  return db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,include_cost,item_sync_run_id,not_before)
    SELECT ?3,owner_member_id,item_no,query_type,keyword,'QUEUED',?4,?5,include_cost,item_sync_run_id,?6 FROM erp_item_queries
    WHERE item_sync_run_id=?1 AND keyword=?2 ORDER BY created_at DESC LIMIT 1`)
    .bind(run, targetJson, crypto.randomUUID(), now, new Date(at + 60*60000).toISOString(), new Date(at).toISOString());
}
