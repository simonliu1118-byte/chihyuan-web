import { clockMinutes } from "../../shared/erp-sync-center";
import { syncStart } from "../erp/sync-schedule";
import { ERP_QUEUE_WAIT_MS, runningFullSync } from "../erp/full-sync-first";
import { expireStaleErpQueries } from "../http/erp-housekeeping";
import { erpNumber, groupBills } from "../../shared/erp-sales-links";
import type { ErpReceivableBill } from "../../shared/erp-item-query";
import { unsettledAmount, agentSupportsPayables, type DifferenceAs, type ErpPayableBill, type FinanceSync, type ReceivableCustomer, type SettledBill } from "../../shared/finance";

/** 未收款每晚整份更新（使用者 2026-12-29）：ERP 查「全部」一次，整份換掉；失敗或沒抓完整就保留前一份。 */
export type FinanceKind = "RECEIVABLE" | "PAYABLE";
const HOUR = 3600000, TAIPEI = 8 * HOUR, DAY = 24 * HOUR;
const RETRY_GAP = 3 * HOUR;

type SnapshotRow = { fetched_at: string | null; query_id: string | null; requested_at: string | null; error_message: string | null; status: string | null };
const snapshot = (db: D1Database, kind: string) => db.prepare(`SELECT s.fetched_at,s.query_id,s.requested_at,s.error_message,q.status
  FROM finance_erp_snapshots s LEFT JOIN erp_item_queries q ON q.id=s.query_id WHERE s.kind=?`).bind(kind).first<SnapshotRow>();
const active = (status: string | null | undefined) => status === "QUEUED" || status === "RUNNING";

export async function readFinanceSync(db: D1Database, kind: FinanceKind, now = Date.now()): Promise<FinanceSync> {
  let row = await snapshot(db, kind);
  if (row?.query_id && active(row.status)) {
    await expireStaleErpQueries(db, now, row.query_id);
    row = await snapshot(db, kind);
  }
  return { fetchedAt: row?.fetched_at ?? null, running: active(row?.status),
    behindSync: row?.status === "QUEUED" ? await runningFullSync(db, now) : null,
    error: row?.status === "EXPIRED" ? "公司電腦沒有回應，請稍後再更新" : row?.status === "FAILED" && !row.error_message ? "ERP 更新逾時或失敗" : row?.error_message ?? null };
}

/** 查詢程式在執行工作時不會回報，所以執行中也算連線。 */
async function agentOnline(db: D1Database, now: number) {
  return !!await db.prepare(`SELECT 1 x WHERE EXISTS(SELECT 1 FROM erp_item_agent_status WHERE id=1 AND last_seen_at>?1)
    OR EXISTS(SELECT 1 FROM erp_item_queries WHERE status='RUNNING')`).bind(new Date(now - 60000).toISOString()).first();
}

/** 舊版查詢程式不會查應付帳款，排了只會一直等。 */
async function agentReads(db: D1Database, kind: FinanceKind) {
  if (kind === "RECEIVABLE") return true;
  const row = await db.prepare("SELECT agent_version v FROM erp_item_agent_status WHERE id=1").first<{ v: string | null }>();
  return agentSupportsPayables(row?.v);
}

/** 已經有人按了更新就沿用同一次；公司電腦沒連線回 OFFLINE，程式太舊回 OUTDATED。 */
export async function startFinanceRefresh(db: D1Database, kind: FinanceKind, now: number, owner: number | null): Promise<"STARTED" | "RUNNING" | "OFFLINE" | "OUTDATED"> {
  const row = await snapshot(db, kind);
  if (active(row?.status)) return "RUNNING";
  if (!await agentReads(db, kind)) return "OUTDATED";
  if (!await agentOnline(db, now)) return "OFFLINE";
  const id = crypto.randomUUID(), at = new Date(now).toISOString();
  await db.batch([
    db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,receivable_scope,status,created_at,expires_at,not_before)
      SELECT ?1,?2,'ALL',?5,'ALL','QUEUED',?3,?4,(SELECT hold_until FROM erp_item_agent_control WHERE id=1 AND hold_until>?3)
      WHERE NOT EXISTS(SELECT 1 FROM finance_erp_snapshots s JOIN erp_item_queries q ON q.id=s.query_id WHERE s.kind=?5 AND q.status IN ('QUEUED','RUNNING'))`)
      .bind(id, owner, at, new Date(now + ERP_QUEUE_WAIT_MS).toISOString(), kind),
    db.prepare(`INSERT INTO finance_erp_snapshots(kind,query_id,requested_at) SELECT ?3,?1,?2 WHERE EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?1)
      ON CONFLICT(kind) DO UPDATE SET query_id=excluded.query_id,requested_at=excluded.requested_at,error_message=NULL`)
      .bind(id, at, kind),
  ]);
  return "STARTED";
}

/**
 * 每 5 分鐘的排程：過了設定的開始時間（預設 02:00、02:10）今天還沒更新成功就跑；失敗每 3 小時再試，公司電腦沒開就不排。
 * 今天更新完才把時間改晚，明天才照新的時間。
 */
export async function scheduleFinanceRefresh(db: D1Database, kind: FinanceKind, now: number) {
  const row = await snapshot(db, kind);
  if (active(row?.status)) return;
  const { time, changedAt } = await syncStart(db, kind), start = clockMinutes(time) * 60000;
  const due = Math.floor((now + TAIPEI - start) / DAY) * DAY + start - TAIPEI;
  const fetched = row?.fetched_at ? Date.parse(row.fetched_at) : 0;
  if (fetched >= due || (changedAt && fetched < Date.parse(changedAt) && fetched >= Math.floor((now + TAIPEI) / DAY) * DAY - TAIPEI)) return;
  if (row?.requested_at && now - Date.parse(row.requested_at) < RETRY_GAP) return;
  if (await db.prepare(`SELECT 1 x WHERE EXISTS(SELECT 1 FROM customer_erp_sync_runs WHERE status='running') OR EXISTS(SELECT 1 FROM supplier_erp_sync_runs WHERE status='running')`).first()) return;
  await startFinanceRefresh(db, kind, now, null);
}

const keepSnapshot = (db: D1Database, kind: FinanceKind, message: string) => [db.prepare(`INSERT INTO finance_erp_snapshots(kind,error_message) VALUES(?,?)
    ON CONFLICT(kind) DO UPDATE SET error_message=excluded.error_message`).bind(kind, message.slice(0, 300))];

/** 應付帳款（ACPR12）整份換掉；已對帳、已付款的標記跟著沖掉的單子消失，台北代付留著（使用者 2026-12-30）。 */
export async function payableSnapshotStatements(db: D1Database, result: { status: string; bills: readonly ErpPayableBill[]; truncated: boolean; error: string | null }, now: string) {
  if (result.status !== "DONE" && result.status !== "NOT_FOUND") return keepSnapshot(db, "PAYABLE", result.error ?? "ERP 更新失敗");
  if (result.truncated) return keepSnapshot(db, "PAYABLE", "ERP 的應付帳款沒有抓完整，保留前一份");
  if (!result.bills.length && await db.prepare("SELECT 1 FROM finance_payables LIMIT 1").first()) return keepSnapshot(db, "PAYABLE", "ERP 沒有回傳任何應付帳款，保留前一份");
  return [
    db.prepare("DELETE FROM finance_payables"),
    db.prepare(`INSERT INTO finance_payables(payable_no,supplier_no,supplier_name,document_date,invoice_no,amount,tax,vouchers_json)
      SELECT json_extract(value,'$.payableNo'),json_extract(value,'$.supplierNo'),json_extract(value,'$.supplierName'),json_extract(value,'$.date'),
        json_extract(value,'$.invoiceNo'),json_extract(value,'$.unpaid'),json_extract(value,'$.tax'),json_extract(value,'$.vouchers') FROM json_each(?)`).bind(JSON.stringify(result.bills)),
    db.prepare("DELETE FROM finance_payable_marks WHERE mark<>'TAIPEI' AND payable_no NOT IN (SELECT payable_no FROM finance_payables)"),
    db.prepare(`INSERT INTO finance_erp_snapshots(kind,fetched_at) VALUES('PAYABLE',?)
      ON CONFLICT(kind) DO UPDATE SET fetched_at=excluded.fetched_at,error_message=NULL`).bind(now),
  ];
}

/** ERP 回傳「全部未收款」後要跟查詢結果一起寫入的內容。 */
export async function receivableSnapshotStatements(db: D1Database, result: { status: string; bills: readonly ErpReceivableBill[]; truncated: boolean; error: string | null }, now: string) {
  const keep = (message: string) => keepSnapshot(db, "RECEIVABLE", message);
  if (result.status !== "DONE" && result.status !== "NOT_FOUND") return keep(result.error ?? "ERP 更新失敗");
  if (result.truncated) return keep("ERP 的未收款沒有抓完整，保留前一份");
  // 全部客戶都沒有未收款不合理，多半是 ERP 畫面沒有正確查詢；保留前一份。
  if (!result.bills.length && await db.prepare("SELECT 1 FROM finance_receivables LIMIT 1").first()) return keep("ERP 沒有回傳任何未收款，保留前一份");
  const rows = groupBills(result.bills).map(group => ({ c: group.customerCode, n: group.customerName, u: Math.round(group.unpaid * 100) / 100, b: group.bills }));
  const checks = await settlementChecks(db, result.bills);
  return [
    ...checks,
    db.prepare("DELETE FROM finance_receivables"),
    db.prepare(`INSERT INTO finance_receivables(customer_code,customer_name,unpaid,bills_json)
      SELECT json_extract(value,'$.c'),json_extract(value,'$.n'),json_extract(value,'$.u'),json_extract(value,'$.b') FROM json_each(?)`).bind(JSON.stringify(rows)),
    db.prepare(`INSERT INTO finance_erp_snapshots(kind,fetched_at) VALUES('RECEIVABLE',?)
      ON CONFLICT(kind) DO UPDATE SET fetched_at=excluded.fetched_at,error_message=NULL`).bind(now),
  ];
}

/** 已對帳的收款：勾的結帳單還在未收款就標出來，沖掉了就算完成（使用者 2026-12-30）。只讀還在等的那幾筆。 */
async function settlementChecks(db: D1Database, bills: readonly ErpReceivableBill[]) {
  const waiting = (await db.prepare("SELECT id,revision,bills_json,difference_as FROM finance_receipt_notices WHERE erp_check IS NOT NULL")
    .all<{ id: number; revision: number; bills_json: string; difference_as: DifferenceAs | null }>()).results;
  if (!waiting.length) return [];
  const current = new Map(bills.map(bill => [bill.billNo, erpNumber(bill.unpaid)]));
  const rows = waiting.map(row => ({ i: row.id, r: row.revision, left: unsettledAmount(JSON.parse(row.bills_json) as SettledBill[], row.difference_as, current) }));
  return [db.prepare(`UPDATE finance_receipt_notices SET erp_check=CASE WHEN j.remaining IS NULL THEN NULL ELSE 'OVERDUE' END,erp_left=j.remaining
    FROM (SELECT json_extract(value,'$.i') id,json_extract(value,'$.r') revision,json_extract(value,'$.left') remaining FROM json_each(?)) j
    WHERE finance_receipt_notices.id=j.id AND finance_receipt_notices.revision=j.revision`).bind(JSON.stringify(rows))];
}

type ReceivableRow = { customer_code: string; customer_name: string; unpaid: number; bills_json: string; noticed: number };
export async function readReceivables(db: D1Database, code: string | null): Promise<ReceivableCustomer[]> {
  const sql = `SELECT r.*,(SELECT COUNT(*) FROM finance_receipt_notices n WHERE n.customer_no=r.customer_code AND n.status IN ('PENDING','AWAITING')) noticed
    FROM finance_receivables r ${code === null ? "" : "WHERE r.customer_code=?"} ORDER BY r.customer_code COLLATE NOCASE`;
  const statement = code === null ? db.prepare(sql) : db.prepare(sql).bind(code);
  return (await statement.all<ReceivableRow>()).results.map(row => ({ code: row.customer_code, name: row.customer_name, unpaid: row.unpaid,
    bills: JSON.parse(row.bills_json) as ErpReceivableBill[], noticed: row.noticed }));
}
