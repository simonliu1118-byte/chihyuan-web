import type { ErpBehindSync } from "../../shared/erp-item-query";

/** 排隊的查詢最多等三小時（要等得到前面的全量同步跑完）；公司電腦沒連線時仍是兩分鐘就逾時。 */
export const ERP_QUEUE_WAIT_MS = 3 * 3600000;

/**
 * 已經開跑的全量同步（商品、客戶、供應商）的下一頁（使用者 2026-12-30：手動查詢要排在正在跑的全量同步後面）。
 * 還沒開跑的、只重查查不到的商品（work_json 有值）、庫別輪替都不算，那些仍排在有人按的查詢後面。
 */
export const FULL_SYNC_PAGE = `(q.item_sync_run_id IS NOT NULL AND q.query_type IN ('ITEM_SYNC','CUSTOMER_SYNC','SUPPLIER_SYNC')
  AND EXISTS(SELECT 1 FROM erp_item_queries d WHERE d.item_sync_run_id=q.item_sync_run_id AND d.status<>'QUEUED')
  AND NOT EXISTS(SELECT 1 FROM item_erp_sync_runs r WHERE r.id=q.item_sync_run_id AND r.work_json IS NOT NULL))`;

/** 順序：進行中的全量同步 → 有人按的（先送先做）→ 背景工作（輪替、還沒開跑的全量、每晚未收款與應付帳款）。取用與佇列畫面用同一個。 */
export const QUEUE_ORDER = `NOT ${FULL_SYNC_PAGE},
  (q.item_sync_run_id IS NOT NULL OR (q.query_type IN ('RECEIVABLE','PAYABLE') AND q.owner_member_id IS NULL)), q.created_at, q.id`;

const RUNS = {
  ITEM_SYNC: { label: "商品全量同步", table: "item_erp_sync_runs", minutes: 20 },
  CUSTOMER_SYNC: { label: "客戶全量同步", table: "customer_erp_sync_runs", minutes: 6 },
  SUPPLIER_SYNC: { label: "供應商全量同步", table: "supplier_erp_sync_runs", minutes: 6 },
} as const;

/** 正在跑的全量同步和預計結束時間（照上一次成功的長度估），沒有就是 null。只讀幾列，排隊中的畫面會一直問。 */
export async function runningFullSync(db: D1Database, now = Date.now()): Promise<ErpBehindSync | null> {
  const page = await db.prepare(`SELECT q.query_type AS type,q.item_sync_run_id AS run FROM erp_item_queries q
    WHERE q.status IN ('QUEUED','RUNNING') AND (q.not_before IS NULL OR q.not_before<=?) AND ${FULL_SYNC_PAGE} LIMIT 1`)
    .bind(new Date(now).toISOString()).first<{ type: keyof typeof RUNS; run: string }>();
  if (!page) return null;
  const { label, table, minutes } = RUNS[page.type];
  const time = await db.prepare(`SELECT started_at AS started,
      (SELECT (julianday(completed_at)-julianday(started_at))*86400000 FROM ${table}
        WHERE kind=?2 AND status='succeeded' AND trigger_type='scheduled' ORDER BY started_at DESC LIMIT 1) AS took
    FROM ${table} WHERE id=?1`).bind(page.run, page.type).first<{ started: string; took: number | null }>();
  const end = time ? Date.parse(time.started) + (time.took ?? minutes * 60000) : now;
  // 比平常久的時候不顯示已經過去的時間。
  return { label, until: new Date(Math.max(end, now + 2 * 60000)).toISOString() };
}
