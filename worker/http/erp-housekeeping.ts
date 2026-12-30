import { AuditService } from "../audit/audit-service";
import { erpHousekeepingPhases } from "../../shared/erp-housekeeping";
import { scheduleItemSync } from "../item/item-erp-sync";
import { scheduleCustomerSync } from "../customer/customer-erp-sync";
import { scheduleSupplierSync } from "../supplier/supplier-erp-sync";
import { pruneSyncTimes, syncTimeStatements } from "../erp/sync-center";
import { scheduleFinanceRefresh } from "../finance/erp-snapshots";
import { healthDownloadFailureStatements, retryHealthDownload } from "../hr/hr-payroll-import";
import { HEALTH_DOWNLOAD_PURPOSE, HEALTH_OFFLINE_TEXT, LAW_DOWNLOAD_PURPOSE } from "../../shared/official-download";
import { clearFinishedContent, settleErpRead } from "../sales-order/erp-read";
import { LAW_OFFLINE_TEXT } from "../../shared/hr-official-updates";
import { lawDownloadFailureStatements, retryLawDownloads } from "../hr/hr-official-updates";

// Finished queries are kept 7 days (user 2026-10-29): the cross-device recent list needs 24 hours
// and the 排程佇列 estimate has its own running averages.
const RETENTION_DAYS = 7 * 24 * 60 * 60 * 1000;
const AGENT_TIMEOUT_MESSAGE = "查詢程式逾時，請重新查詢";
/** Whole past Taiwan days the daily summary looks back on, so a missed run is made up; safely inside RETENTION_DAYS. */
const SUMMARY_DAYS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
const TAIWAN_MS = 8 * 60 * 60 * 1000;
type ChangedJob = { id: string; owner_member_id: number; item_no: string; query_type: string; target_code: string | null };

/** A failed/expired stocktake write cannot leave the sheet stuck in WRITING. */
async function failExpiredStocktakeWrite(db:D1Database,sheet:string,id:string,now:string,reason:string){
  const out=await db.prepare(`UPDATE stocktake_sheets
    SET status='WRITE_FAILED',write_result_json=?,version=version+1,updated_at=?
    WHERE sheet_no=? AND status='WRITING' AND write_query_id=?`)
    .bind(JSON.stringify({results:[],mismatches:[],error:reason}),now,sheet,id).run();
  if(out.meta.changes)await new AuditService(db).record({
    entityType:"stocktake",entityKey:sheet,action:"stocktake.write_failed",actorEmployeeId:null,
    statusFrom:"WRITING",statusTo:"WRITE_FAILED",metadata:{jobId:id,reason:"AGENT_TIMEOUT"}
  });
}


/**
 * Marks queued queries the ERP Agent will not pick up as EXPIRED, and running ones past their time as
 * FAILED (AGENT_TIMEOUT). The cron runs it for all queries every 5 minutes; a member waiting on their own
 * query runs it for that one query when reading it, so the timeout shows at once (user 2026-11-03).
 * Each UPDATE is conditional with RETURNING, so concurrent callers record a change only once.
 */
export async function expireStaleErpQueries(db: D1Database, nowMs: number, onlyId?: string): Promise<void> {
  const now = new Date(nowMs);
  const nowIso = now.toISOString();
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();
  const one = onlyId ? " AND id=?9" : "";
  // One indexed probe, no UPDATE statements while neither queue nor Agent has active work.
  const active = onlyId
    ? await db.prepare("SELECT status='QUEUED' AS queued, status='RUNNING' AS running FROM erp_item_queries WHERE id=?1").bind(onlyId).first<{ queued: number; running: number }>()
    : await db.prepare(`SELECT
    EXISTS(SELECT 1 FROM erp_item_queries WHERE status='QUEUED') AS queued,
    EXISTS(SELECT 1 FROM erp_item_queries WHERE status='RUNNING') AS running`
  ).first<{ queued: number; running: number }>();

  let expired: ChangedJob[] = [];
  let timedOut: ChangedJob[] = [];
  if (active?.queued) {
    const rows = await db.prepare(
      `UPDATE erp_item_queries SET status='EXPIRED', completed_at=?1
       WHERE status='QUEUED' AND (expires_at<=?1 OR (COALESCE(not_before,created_at)<=?2
         AND item_sync_run_id IS NULL AND query_type<>'OFFICIAL_DOWNLOAD' AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE status='RUNNING')
         AND NOT EXISTS(SELECT 1 FROM erp_item_agent_status WHERE id=1 AND last_seen_at>?3)))${one.replace("?9", "?4")}
       RETURNING id,owner_member_id,item_no,query_type,target_code`
    ).bind(...[nowIso, ago(120), ago(60), ...(onlyId ? [onlyId] : [])]).all<ChangedJob>();
    expired = rows.results ?? [];
  }
  if (active?.running) {
    const rows = await db.prepare(
    `UPDATE erp_item_queries SET status='FAILED', completed_at=?1, error_code='AGENT_TIMEOUT', error_message=?2
      WHERE status='RUNNING' AND (
        (query_type='STOCKTAKE_WRITE' AND started_at<=?7)
        OR (query_type IN ('RESTOCK','STOCKTAKE_SYNC','ITEM_SYNC','CUSTOMER_SYNC','SUPPLIER_SYNC') AND started_at<=?6)
        OR (query_type IN ('SALES','PURCHASES','RECEIVABLE','PAYABLE','ORDER') AND started_at<=?5)
        OR (query_type NOT IN ('SALES','PURCHASES','RECEIVABLE','PAYABLE','ORDER','RESTOCK','STOCKTAKE_SYNC','STOCKTAKE_WRITE','ITEM_SYNC','CUSTOMER_SYNC','SUPPLIER_SYNC') AND include_history=0 AND started_at<=?3)
        OR (query_type NOT IN ('SALES','PURCHASES','RECEIVABLE','PAYABLE','ORDER','RESTOCK','STOCKTAKE_SYNC','STOCKTAKE_WRITE','ITEM_SYNC','CUSTOMER_SYNC','SUPPLIER_SYNC') AND include_history=1 AND started_at<=?4))${one.replace("?9", "?8")}
      RETURNING id,owner_member_id,item_no,query_type,target_code`
  ).bind(...[nowIso, AGENT_TIMEOUT_MESSAGE, ago(180), ago(300), ago(600), ago(1800), ago(3600), ...(onlyId ? [onlyId] : [])]).all<ChangedJob>();
    timedOut = rows.results ?? [];
  }
  const audit = new AuditService(db);
  // 銷售工單正在等的單據：讀不到就放進待處理，不會一直停在讀取中。
  for (const [jobs, error] of [[expired, "公司電腦的查詢程式沒有連線"], [timedOut, "ERP 讀取逾時"]] as const)
    for (const job of jobs) if (job.query_type === "ORDER") {
      const statements = await settleErpRead(db, job.id, { status: "FAILED", order: null, error }, nowIso);
      if (statements.length) await db.batch(statements);
    }
  for (const job of expired) {
    await audit.record({ entityType: "erp_item_query", entityKey: job.id,
      action: "erp_item_query.expired", actorEmployeeId: job.owner_member_id,
      statusFrom: "QUEUED", statusTo: "EXPIRED", metadata: { itemNo: job.item_no } });
    if (job.query_type === "STOCKTAKE_WRITE" && job.target_code)
      await failExpiredStocktakeWrite(db, job.target_code, job.id, nowIso, "等待 ERP 處理逾時");
    // A download nobody claimed in 24 hours: the company PC is off or its Agent is too old; the next schedule asks again.
    if (job.query_type === "OFFICIAL_DOWNLOAD" && job.item_no === HEALTH_DOWNLOAD_PURPOSE)
      await db.batch(healthDownloadFailureStatements(db, HEALTH_OFFLINE_TEXT, nowIso, false));
    if (job.query_type === "OFFICIAL_DOWNLOAD" && job.item_no === LAW_DOWNLOAD_PURPOSE && job.target_code)
      await db.batch(lawDownloadFailureStatements(db, "law:" + job.target_code, LAW_OFFLINE_TEXT, nowIso));
  }
  for (const job of timedOut) {
    await audit.record({ entityType: "erp_item_query", entityKey: job.id,
      action: "erp_item_query.failed", actorEmployeeId: job.owner_member_id,
      statusFrom: "RUNNING", statusTo: "FAILED",
      metadata: { itemNo: job.item_no, outcome: "AGENT_TIMEOUT" } });
    if (job.query_type === "STOCKTAKE_WRITE" && job.target_code)
      await failExpiredStocktakeWrite(db, job.target_code, job.id, nowIso, "ERP 寫回逾時，請管理員核對後重新寫回");
    if (job.query_type === "OFFICIAL_DOWNLOAD" && job.item_no === HEALTH_DOWNLOAD_PURPOSE)
      await db.batch(healthDownloadFailureStatements(db, "公司電腦下載逾時，健保表尚未下載", nowIso, false));
    if (job.query_type === "OFFICIAL_DOWNLOAD" && job.item_no === LAW_DOWNLOAD_PURPOSE && job.target_code)
      await db.batch(lawDownloadFailureStatements(db, "law:" + job.target_code, "公司電腦下載逾時，尚未下載", nowIso));
  }
}

/**
 * An automatic query (nobody asked for it) that simply succeeded: a few hundred a day, all alike, so it gets no Audit
 * row of its own (user 2026-12-27). Failures, 查無資料 and everything a person asked for still do, and so does an
 * official download, whose row is the evidence of where the file came from.
 */
export function isRoutineErpSuccess(ownerMemberId: number | null, queryType: string, status: string): boolean {
  return ownerMemberId == null && status === "DONE" && queryType !== "OFFICIAL_DOWNLOAD";
}

/** One Audit row per Taiwan day with the number of routine successes by query type; a day already written is left alone. */
async function recordDailyErpSummary(db: D1Database, nowMs: number): Promise<void> {
  const today = Math.floor((nowMs + TAIWAN_MS) / DAY_MS) * DAY_MS - TAIWAN_MS;
  const rows = (await db.prepare(
    `SELECT date(completed_at,'+8 hours') AS day,query_type,COUNT(*) AS n FROM erp_item_queries
     WHERE completed_at>=?1 AND completed_at<?2 AND owner_member_id IS NULL AND status='DONE' AND query_type<>'OFFICIAL_DOWNLOAD'
     GROUP BY day,query_type ORDER BY day,query_type`
  ).bind(new Date(today - SUMMARY_DAYS * DAY_MS).toISOString(), new Date(today).toISOString())
    .all<{ day: string; query_type: string; n: number }>()).results ?? [];
  const days = new Map<string, Record<string, number>>();
  for (const row of rows) days.set(row.day, { ...days.get(row.day), [row.query_type]: row.n });
  const audit = new AuditService(db);
  for (const [day, counts] of days) {
    await audit.prepareRecord({
      entityType: "erp_item_query", entityKey: day, action: "erp_item_query.daily_summary", actorEmployeeId: null,
      // Dated at the end of the day it describes, so the Audit list shows it under that day.
      occurredAt: new Date(Date.parse(day + "T00:00:00.000Z") - TAIWAN_MS + DAY_MS - 1000).toISOString(),
      metadata: { date: day, total: Object.values(counts).reduce((sum, n) => sum + n, 0), counts },
    }, {
      sql: "NOT EXISTS (SELECT 1 FROM audit_events WHERE entity_type='erp_item_query' AND entity_key=? AND action='erp_item_query.daily_summary')",
      values: [day],
    }).run();
  }
}

/** Scheduled-only maintenance (the single CY Web cron). No HTTP request can invoke this function. */
export async function runErpHousekeeping(db: D1Database, scheduledTime: number, transport: typeof fetch = fetch): Promise<void> {
  const phases = erpHousekeepingPhases(scheduledTime);
  const now = new Date(scheduledTime);
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();
  await expireStaleErpQueries(db, scheduledTime);
  await scheduleItemSync(db, scheduledTime);
  await scheduleCustomerSync(db, scheduledTime);
  await scheduleSupplierSync(db, scheduledTime);
  await scheduleFinanceRefresh(db, "RECEIVABLE", scheduledTime);
  await scheduleFinanceRefresh(db, "PAYABLE", scheduledTime);
  // 實際跑多久：每次結束記一筆，給 ERP 同步頁估時間。寫不進去不影響其他維護工作。
  await db.batch([...syncTimeStatements(db, scheduledTime, phases.retention ? 7 : 1), ...(phases.retention ? [pruneSyncTimes(db, scheduledTime)] : [])])
    .catch(() => console.error("[erp_sync_times_failed]"));
  // Daily (Taiwan 03:15): ask the company PC for the 一般健保 table again while the last attempt did not finish.
  if (phases.retention) await retryHealthDownload(db, now.toISOString(), transport).catch(() => undefined);
  if (phases.retention) await retryLawDownloads(db, now.toISOString()).catch(() => undefined);
  if (phases.retention) await clearFinishedContent(db, scheduledTime).catch(() => console.error("[sales_order_content_failed]"));
  if (phases.purge) {
    // Every 5 minutes reads only the last hour's completions; the daily pass (lower bound '')
    // sweeps anything a missed run left, so reads do not grow with the retention.
    await db.prepare(
      "UPDATE erp_item_queries SET fields_json=NULL,warehouses_json=NULL,batches_json=NULL,history_json=NULL,items_json=NULL,result_json=NULL WHERE completed_at<?1 AND completed_at>=?2 AND (fields_json IS NOT NULL OR warehouses_json IS NOT NULL OR batches_json IS NOT NULL OR history_json IS NOT NULL OR items_json IS NOT NULL OR result_json IS NOT NULL)"
    ).bind(ago(300), phases.retention ? "" : ago(3600)).run();
  }
  if (phases.retention) {
    // A summary that fails today is made up by the next daily run; the retention below goes on either way.
    await recordDailyErpSummary(db, scheduledTime).catch(() => console.error("[erp_daily_summary_failed]"));
    await db.prepare("DELETE FROM erp_item_queries WHERE completed_at<?1")
      .bind(new Date(now.getTime() - RETENTION_DAYS).toISOString()).run();
  }
}
