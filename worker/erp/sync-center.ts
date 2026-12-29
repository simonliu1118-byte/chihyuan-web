import { AuditService } from "../audit/audit-service";
import { customerSyncRuns, startCustomerSync } from "../customer/customer-erp-sync";
import { startFinanceRefresh } from "../finance/erp-snapshots";
import { itemsNotFoundCount, itemSyncSettings, startItemRecheck, startItemSync } from "../item/item-erp-sync";
import { startSupplierSync } from "../supplier/supplier-erp-sync";
import { agentSupportsCustomerSync, CUSTOMER_SYNC_MIN_AGENT_VERSION, newCustomerSyncCodes } from "../../shared/customer-erp-sync";
import {
  ERP_SYNC_DEFAULT_TIMES, ERP_SYNC_KINDS, ERP_SYNC_LABELS, type ErpSyncKind, type ErpSyncOverview, type ErpSyncRun,
} from "../../shared/erp-sync-center";
import { agentSupportsPayables, PAYABLE_AGENT_VERSION } from "../../shared/finance";
import { agentSupportsSupplierSync, SUPPLIER_SYNC_MIN_AGENT_VERSION } from "../../shared/supplier-erp-sync";

/** 帳號與系統 › ERP 同步（使用者 2026-12-30）：每日同步的時間、實際執行時間、紀錄與手動開始，集中在這裡。 */
const RUNS = {
  ITEM: { table: "item_erp_sync_runs", kind: "ITEM_SYNC", recheck: "work_json IS NOT NULL" },
  ITEM_DETAIL: { table: "item_erp_sync_runs", kind: "ITEM_DETAIL_SYNC", recheck: "0" },
  CUSTOMER: { table: "customer_erp_sync_runs", kind: "CUSTOMER_SYNC", recheck: "0" },
  SUPPLIER: { table: "supplier_erp_sync_runs", kind: "SUPPLIER_SYNC", recheck: "0" },
} as const;
const isFinance = (kind: ErpSyncKind): kind is "RECEIVABLE" | "PAYABLE" => kind === "RECEIVABLE" || kind === "PAYABLE";
const SAMPLES = 7;
const DAY_MS = 86400000;

/**
 * 記下已經結束的同步實際跑了多久：從查詢程式開始做第一個工作算起，不含排隊。排程每 5 分鐘看最近一天，每天看一次七天
 * （ERP 查詢只留七天）。每一次只算一遍。只重查查不到的商品不算平常的長度，不記。
 */
export function syncTimeStatements(db: D1Database, now: number, days = 1): D1PreparedStatement[] {
  const since = new Date(now - days * DAY_MS).toISOString();
  return [
    ...(Object.keys(RUNS) as (keyof typeof RUNS)[]).map(kind => db.prepare(`INSERT INTO erp_sync_times(run_id,kind,manual,succeeded,started_at,completed_at,error_message)
      SELECT r.id,?1,r.trigger_type='manual',r.status='succeeded',
        (SELECT MIN(q.started_at) FROM erp_item_queries q WHERE q.item_sync_run_id=r.id),r.completed_at,r.error_message
      FROM ${RUNS[kind].table} r WHERE r.kind=?2 AND r.started_at>=?3 AND r.status<>'running' AND r.completed_at IS NOT NULL AND NOT (${RUNS[kind].recheck})
        AND NOT EXISTS(SELECT 1 FROM erp_sync_times t WHERE t.run_id=r.id)
        AND EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=r.id AND q.started_at IS NOT NULL)`).bind(kind, RUNS[kind].kind, since)),
    ...(["RECEIVABLE", "PAYABLE"] as const).map(kind => db.prepare(`INSERT INTO erp_sync_times(run_id,kind,manual,succeeded,started_at,completed_at,error_message)
      SELECT q.id,?1,q.owner_member_id IS NOT NULL,q.status IN ('DONE','NOT_FOUND') AND s.error_message IS NULL,q.started_at,q.completed_at,coalesce(s.error_message,q.error_message)
      FROM erp_item_queries q LEFT JOIN finance_erp_snapshots s ON s.kind=?1 AND s.query_id=q.id
      WHERE q.query_type=?1 AND q.created_at>=?2 AND q.receivable_scope='ALL' AND q.started_at IS NOT NULL AND q.completed_at IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM erp_sync_times t WHERE t.run_id=q.id)`).bind(kind, since)),
  ];
}
export const pruneSyncTimes = (db: D1Database, now: number) =>
  db.prepare("DELETE FROM erp_sync_times WHERE started_at<?").bind(new Date(now - 90 * DAY_MS).toISOString());

type RunRow = { id: string; started_at: string; completed_at: string | null; manual: number; status: ErpSyncRun["status"]; recheck: number; error_message: string | null;
  read_count: number; added_count: number; updated_count: number; retired_count: number; restored_count: number; failed_count: number };
const runsStatement = (db: D1Database, kind: keyof typeof RUNS, limit: number) => db.prepare(`SELECT id,started_at,completed_at,trigger_type='manual' AS manual,status,
    ${RUNS[kind].recheck} AS recheck,error_message,read_count,added_count,updated_count,retired_count,restored_count,failed_count
  FROM ${RUNS[kind].table} WHERE kind=? ORDER BY started_at DESC,id DESC LIMIT ?`).bind(RUNS[kind].kind, limit);
const toRun = (row: RunRow): ErpSyncRun => ({ id: row.id, startedAt: row.started_at, completedAt: row.completed_at, manual: !!row.manual, status: row.status,
  ...(row.recheck ? { recheck: true } : {}), error: row.error_message,
  counts: { read: row.read_count, added: row.added_count, updated: row.updated_count, retired: row.retired_count, restored: row.restored_count, failed: row.failed_count } });

/** 未收款、應付帳款：執行中的那一次加上記下來的紀錄。 */
const financeStatement = (db: D1Database, kind: "RECEIVABLE" | "PAYABLE", limit: number) => db.prepare(`SELECT * FROM (
    SELECT q.id,q.created_at AS started_at,NULL AS completed_at,q.owner_member_id IS NOT NULL AS manual,'running' AS status,NULL AS error_message
      FROM finance_erp_snapshots s JOIN erp_item_queries q ON q.id=s.query_id WHERE s.kind=?1 AND q.status IN ('QUEUED','RUNNING')
    UNION ALL SELECT * FROM (SELECT run_id,started_at,completed_at,manual,CASE WHEN succeeded THEN 'succeeded' ELSE 'failed' END,error_message
      FROM erp_sync_times WHERE kind=?1 ORDER BY started_at DESC LIMIT ?2)
  ) ORDER BY started_at DESC LIMIT ?2`).bind(kind, limit);
const toFinanceRun = (row: RunRow): ErpSyncRun => ({ id: row.id, startedAt: row.started_at, completedAt: row.completed_at, manual: !!row.manual,
  status: row.status, counts: null, error: row.error_message });
const runs = (db: D1Database, kind: ErpSyncKind, limit: number) => isFinance(kind) ? financeStatement(db, kind, limit) : runsStatement(db, kind, limit);
const toRuns = (kind: ErpSyncKind, rows: readonly RunRow[]) => rows.map(isFinance(kind) ? toFinanceRun : toRun);

export async function syncHistory(db: D1Database, kind: ErpSyncKind): Promise<ErpSyncRun[]> {
  await db.batch(syncTimeStatements(db, Date.now()));
  return toRuns(kind, (await runs(db, kind, 10).all<RunRow>()).results);
}

export async function syncOverview(db: D1Database, now = Date.now()): Promise<ErpSyncOverview> {
  const today = new Date(Math.floor((now + 8 * 3600000) / DAY_MS) * DAY_MS - 8 * 3600000).toISOString();
  await db.batch(syncTimeStatements(db, now));
  const batch = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT kind,start_time FROM erp_sync_schedules"),
    db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1"),
    db.prepare(`SELECT c.checked_at FROM item_erp_detail_checks c INDEXED BY idx_item_erp_detail_oldest
      JOIN items i ON i.id=c.item_id WHERE i.is_active=1 ORDER BY c.checked_at,c.item_id LIMIT 1`),
    db.prepare("SELECT COUNT(*) AS n FROM item_erp_sync_runs WHERE kind='ITEM_NO' AND started_at>=?").bind(today),
    ...ERP_SYNC_KINDS.map(kind => runs(db, kind, 1)),
    ...ERP_SYNC_KINDS.map(kind => db.prepare(`SELECT (julianday(completed_at)-julianday(started_at))*1440 AS minutes FROM erp_sync_times
      WHERE kind=? AND succeeded=1 ORDER BY started_at DESC LIMIT ${SAMPLES}`).bind(kind)),
  ]);
  const [detail, notFound, customers] = await Promise.all([itemSyncSettings(db), itemsNotFoundCount(db), customerSyncRuns(db, 10)]);
  const times = new Map(batch[0].results.map(row => [String(row.kind), String(row.start_time)]));
  const version = batch[1].results[0]?.agent_version as string | null | undefined;
  const done = customers.filter(run => run.status === "succeeded" && run.codes), codes = done[0]?.codes ?? [];
  const plain = (rows: typeof codes) => rows.map(({ field, code, count }) => ({ field, code, count }));
  return {
    items: ERP_SYNC_KINDS.map((kind, index) => {
      const minutes = batch[4 + ERP_SYNC_KINDS.length + index].results.map(row => Math.max(1, Math.round(Number(row.minutes)))).sort((a, b) => a - b);
      return { kind, time: kind === "ITEM_DETAIL" ? detail.detailTime : times.get(kind) ?? ERP_SYNC_DEFAULT_TIMES[kind], limit: kind === "ITEM_DETAIL" ? detail.detailLimit : null,
        usual: minutes.length ? minutes[Math.floor(minutes.length / 2)] : null, longest: minutes.at(-1) ?? null,
        last: toRuns(kind, batch[4 + index].results as unknown as RunRow[])[0] ?? null, needsAgent: needsAgent(kind, version) };
    }),
    notFound, oldestCheckedAt: (batch[2].results[0]?.checked_at as string | undefined) ?? null, singlesToday: Number(batch[3].results[0]?.n ?? 0),
    unmappedCodes: plain(codes.filter(row => !row.mapped)), newCodes: plain(newCustomerSyncCodes(codes, done[1]?.codes ?? null)),
  };
}
function needsAgent(kind: ErpSyncKind, version: string | null | undefined): string | null {
  if (kind === "CUSTOMER") return agentSupportsCustomerSync(version) ? null : CUSTOMER_SYNC_MIN_AGENT_VERSION;
  if (kind === "SUPPLIER") return agentSupportsSupplierSync(version) ? null : SUPPLIER_SYNC_MIN_AGENT_VERSION;
  if (kind === "PAYABLE") return agentSupportsPayables(version) ? null : PAYABLE_AGENT_VERSION;
  return null;
}

const active = (kind: ErpSyncKind) => ({ code: "ERP_SYNC_ACTIVE", message: ERP_SYNC_LABELS[kind] + "同步已經在排隊或執行中" });
/** 手動開始一次；null 是成功。 */
export async function startSync(db: D1Database, kind: ErpSyncKind, now: string, owner: number): Promise<{ code: string; message: string } | null> {
  if (isFinance(kind)) {
    const result = await startFinanceRefresh(db, kind, Date.parse(now), owner);
    if (result === "OFFLINE") return { code: "ERP_AGENT_OFFLINE", message: "公司電腦的查詢程式沒有連線" };
    if (result === "OUTDATED") return { code: "ERP_AGENT_OUTDATED", message: "公司電腦的查詢程式要更新到 " + PAYABLE_AGENT_VERSION + " 以上" };
    return result === "RUNNING" ? active(kind) : null;
  }
  if (kind === "ITEM_DETAIL") {
    const { detailLimit } = await itemSyncSettings(db);
    return await startItemSync(db, now, "manual", owner, null, detailLimit) ? null : active(kind);
  }
  const start = kind === "ITEM" ? startItemSync : kind === "CUSTOMER" ? startCustomerSync : startSupplierSync;
  return await start(db, now, "manual", owner) ? null : active(kind);
}
export async function recheckMissingItems(db: D1Database, now: string): Promise<{ code: string; message: string } | null> {
  const result = await startItemRecheck(db, now);
  return result === "started" ? null : result === "none" ? { code: "ERP_SYNC_NOTHING", message: "沒有 ERP 查不到的商品" } : active("ITEM");
}

/** 只寫有改的時間，每一項留一筆異動紀錄。 */
export async function saveSyncTimes(db: D1Database, next: { times: Partial<Record<ErpSyncKind, string>>; limit: number | null },
  context: { actor: number; now: string; requestId: string }): Promise<void> {
  const current = await syncOverviewTimes(db), audit = new AuditService(db), statements: D1PreparedStatement[] = [];
  for (const kind of ERP_SYNC_KINDS) {
    const old = current[kind], time = next.times[kind] ?? old.time, limit = kind === "ITEM_DETAIL" ? next.limit ?? old.limit : null;
    if (time === old.time && limit === old.limit) continue;
    statements.push(kind === "ITEM_DETAIL"
      ? db.prepare(`INSERT INTO item_erp_sync_settings(id,detail_limit,detail_time) VALUES(1,?1,?2)
          ON CONFLICT(id) DO UPDATE SET detail_limit=excluded.detail_limit,detail_time=excluded.detail_time`).bind(limit, time)
      : db.prepare(`INSERT INTO erp_sync_schedules(kind,start_time,updated_at,updated_by) VALUES(?1,?2,?3,?4)
          ON CONFLICT(kind) DO UPDATE SET start_time=excluded.start_time,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).bind(kind, time, context.now, context.actor),
    audit.prepareRecord({ entityType: "erp_sync_schedule", entityKey: ERP_SYNC_LABELS[kind], action: "erp_sync_schedule.updated", actorEmployeeId: context.actor,
      occurredAt: context.now, requestId: context.requestId,
      before: { startTime: old.time, ...(limit !== old.limit ? { nightlyLimit: old.limit } : {}) }, after: { startTime: time, ...(limit !== old.limit ? { nightlyLimit: limit } : {}) } }));
  }
  if (statements.length) await db.batch(statements);
}
async function syncOverviewTimes(db: D1Database): Promise<Record<ErpSyncKind, { time: string; limit: number | null }>> {
  const [rows, detail] = await Promise.all([db.prepare("SELECT kind,start_time FROM erp_sync_schedules").all<{ kind: string; start_time: string }>(), itemSyncSettings(db)]);
  const times = new Map(rows.results.map(row => [row.kind, row.start_time]));
  return Object.fromEntries(ERP_SYNC_KINDS.map(kind => [kind, kind === "ITEM_DETAIL" ? { time: detail.detailTime, limit: detail.detailLimit }
    : { time: times.get(kind) ?? ERP_SYNC_DEFAULT_TIMES[kind], limit: null }])) as Record<ErpSyncKind, { time: string; limit: number | null }>;
}
