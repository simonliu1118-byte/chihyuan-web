import { ERP_QUEUE_WAIT_MS } from "../erp/full-sync-first";
import { foundAgainStatement } from "../item/erp-missing";
import { SYNC_UNREADABLE, retryRead, untrustedRead } from "../item/erp-sync-retry";
import { vendorNameStatement } from "./supplier-ordering";
import type { ErpField } from "../../shared/erp-item-query";
import { ErpSyncInputError, validItemSyncCode, type ItemSyncTarget } from "../../shared/item-erp-sync";
import {
  agentSupportsSupplierSync, parseErpSupplierProfile, parseSupplierSyncTarget, supplierCodeOf,
  SUPPLIER_SYNC_COMPARE_LIMIT, SUPPLIER_SYNC_FIRST_CODE, SUPPLIER_SYNC_LAST_CODE, SUPPLIER_SYNC_PAGE_LIMIT, SUPPLIER_SYNC_FALLBACK_TIME,
  type ErpSupplierProfile, type SupplierSyncRun,
} from "../../shared/supplier-erp-sync";

/**
 * 供應商由鼎新 ERP 同步（V0.34.30，使用者 2026-12-27），仿客戶同步（worker/customer/customer-erp-sync.ts）：
 * PURI01 依廠商代號分頁（每頁 500），全部頁面跑完後，網站上有、ERP 這次沒回的廠商，再用廠商代號問一次，
 * 仍查無才標成「ERP 已刪除」（erp_missing_since，資料保留，之後再出現就自動恢復）。
 * 供應商只由同步建立，不會自動變成叫貨的廠商（使用者 2026-12-27）；已加入叫貨的，名稱跟著 ERP 簡稱改（V0.34.43）。
 */
const RANGE = { codeFrom: SUPPLIER_SYNC_FIRST_CODE, codeTo: SUPPLIER_SYNC_LAST_CODE };
type Stored = { id: number; supplier_no: string; erp_profile_json: string; erp_missing_since: string | null };
const encoder = new TextEncoder();
const RETRY_AFTER_MS = 26*3600000;
const RETRY_GAP_MS = 3*3600000;

function jsonBatches(rows: readonly unknown[]): string[] {
  const batches: string[] = [];
  let current: string[] = [], bytes = 2;
  for (const row of rows) {
    const json = JSON.stringify(row), count = encoder.encode(json).byteLength+1;
    if (current.length && bytes+count > 1700000) {
      batches.push("["+current.join(",")+"]");
      bytes = 2;
      current = [];
    }
    current.push(json);
    bytes += count;
  }
  if (current.length) batches.push("["+current.join(",")+"]");
  return batches;
}

/** The changed suppliers of one page, written in one INSERT … ON CONFLICT per ~1.7 MB. ERP keeps its own history. */
export async function supplierMasterStatements(db: D1Database, profiles: readonly ErpSupplierProfile[], now: string) {
  const statements: D1PreparedStatement[] = [];
  let added = 0, updated = 0, restored = 0;
  for (let i = 0; i < profiles.length; i += SUPPLIER_SYNC_COMPARE_LIMIT) {
    const page = profiles.slice(i, i+SUPPLIER_SYNC_COMPARE_LIMIT);
    const stored = await db.prepare(`SELECT id,supplier_no,erp_profile_json,erp_missing_since FROM suppliers
      WHERE supplier_no IN (${page.map(() => "?").join(",")})`).bind(...page.map(supplierCodeOf)).all<Stored>();
    const byCode = new Map(stored.results.map(row => [row.supplier_no, row]));
    if (stored.results.length) statements.push(foundAgainStatement(db, "SUPPLIER", stored.results.map(row => row.id)));
    const writes = [];
    for (const profile of page) {
      const code = supplierCodeOf(profile), old = byCode.get(code), json = JSON.stringify(profile);
      if (old && !old.erp_missing_since && old.erp_profile_json === json) continue;
      const f = profile.fields;
      writes.push({ code, profile, shortName: f.簡稱 || f.公司全名 || code, fullName: f.公司全名 ?? null, taxId: f.統一編號 ?? null });
      if (!old) added++;
      else if (old.erp_missing_since) restored++;
      else updated++;
    }
    for (const json of jsonBatches(writes))
      statements.push(db.prepare(`INSERT INTO suppliers(supplier_no,short_name,full_name,tax_id,erp_profile_json,erp_synced_at,created_at,updated_at)
        SELECT value->>'code',value->>'shortName',value->>'fullName',value->>'taxId',value->'profile',?2,?2,?2
        FROM json_each(?1) WHERE true
        ON CONFLICT(supplier_no) DO UPDATE SET
          short_name=excluded.short_name,full_name=excluded.full_name,tax_id=excluded.tax_id,
          erp_profile_json=excluded.erp_profile_json,erp_synced_at=?2,erp_missing_since=NULL,
          revision=suppliers.revision+1,updated_at=?2,updated_by=NULL`).bind(json, now));
  }
  if (updated || restored) statements.push(vendorNameStatement(db, now));
  return { statements, added, updated, restored, read: profiles.length };
}

/** A run's first page waits up to a day for a query program that knows SUPPLIER_SYNC; later pages wait an hour. */
function queue(db: D1Database, run: string, now: string, owner: number|null, target: ItemSyncTarget, waitMs = 60*60000) {
  const expires = new Date(Date.parse(now)+waitMs).toISOString();
  const code = "codes" in target ? target.codes[0] : target.codeFrom;
  return db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
    SELECT ?1,?2,?3,'SUPPLIER_SYNC',?4,'QUEUED',?5,?6,id FROM supplier_erp_sync_runs WHERE id=?7 AND status='running'`)
    .bind(crypto.randomUUID(), owner, code, JSON.stringify(target), now, expires, run);
}

export async function startSupplierSync(db: D1Database, now: string, trigger: "manual"|"scheduled", owner: number|null,
  day: string|null = null): Promise<string|null> {
  const id = crypto.randomUUID();
  if (day && await db.prepare("SELECT 1 FROM supplier_erp_sync_runs WHERE kind='SUPPLIER_SYNC' AND scheduled_day=?").bind(day).first()) return null;
  if (await db.prepare("SELECT 1 FROM supplier_erp_sync_runs WHERE kind='SUPPLIER_SYNC' AND status='running'").first()) return null;
  const result = await db.batch([
    db.prepare(`INSERT INTO supplier_erp_sync_runs(id,kind,trigger_type,scheduled_day,started_at,status)
      VALUES(?,'SUPPLIER_SYNC',?,?,?,'running') ON CONFLICT DO NOTHING`).bind(id, trigger, day, now),
    queue(db, id, now, owner, RANGE, 24*3600000),
  ]);
  return result[0].meta.changes === 1 ? id : null;
}

/**
 * Every cron tick: clean up runs whose jobs are gone, start the daily run once today's scheduled customer run
 * (01:30 Taipei) has ended, succeeded or failed (or from 03:00 when there is none today), and catch up
 * (at most every 3 hours) when no run has succeeded for 26 hours, so the first sync starts by itself
 * once CY Web and the query program both support it.
 */
export async function scheduleSupplierSync(db: D1Database, time: number) {
  const now = new Date(time).toISOString(), taipei = new Date(time+8*3600000).toISOString();
  const orphaned = await db.prepare(`SELECT id FROM supplier_erp_sync_runs WHERE status='running'
    AND NOT EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=supplier_erp_sync_runs.id
      AND q.status IN ('QUEUED','RUNNING'))`).all<{id: string}>();
  if (orphaned.results.length) {
    const ids = JSON.stringify(orphaned.results.map(row => row.id));
    await db.batch([
      db.prepare(`UPDATE supplier_erp_sync_runs SET status='failed',completed_at=?1,error_message='ERP 同步工作已中斷'
        WHERE id IN (SELECT value FROM json_each(?2)) AND status='running'
          AND NOT EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=supplier_erp_sync_runs.id AND q.status IN ('QUEUED','RUNNING'))`).bind(now, ids),
      db.prepare(`DELETE FROM supplier_erp_sync_pages WHERE run_id IN
        (SELECT id FROM supplier_erp_sync_runs WHERE id IN (SELECT value FROM json_each(?1)) AND status='failed')`).bind(ids),
    ]);
  }
  const agent = await db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version: string|null}>();
  if (!agentSupportsSupplierSync(agent?.agent_version)) return;
  const minute = (value: string) => Number(value.slice(0, 2))*60+Number(value.slice(3, 5));
  const today = taipei.slice(0, 10);
  const customer = await db.prepare(`SELECT status FROM customer_erp_sync_runs WHERE kind='CUSTOMER_SYNC' AND scheduled_day=?`)
    .bind(today).first<{status: string}>();
  if (customer ? customer.status !== "running" : minute(taipei.slice(11, 16)) >= minute(SUPPLIER_SYNC_FALLBACK_TIME)) {
    // One scheduled run per day: startSupplierSync does nothing when today's has already started.
    if (await startSupplierSync(db, now, "scheduled", null, today)) return;
    if (await db.prepare("SELECT 1 FROM supplier_erp_sync_runs WHERE kind='SUPPLIER_SYNC' AND scheduled_day=?").bind(today).first()) return;
  }
  const recent = await db.prepare(`SELECT
      (SELECT MAX(completed_at) FROM supplier_erp_sync_runs WHERE kind='SUPPLIER_SYNC' AND status='succeeded') succeeded,
      (SELECT MAX(started_at) FROM supplier_erp_sync_runs WHERE kind='SUPPLIER_SYNC') started`).first<{succeeded: string|null; started: string|null}>();
  if ((!recent?.succeeded || time-Date.parse(recent.succeeded) >= RETRY_AFTER_MS)
      && (!recent?.started || time-Date.parse(recent.started) >= RETRY_GAP_MS))
    await startSupplierSync(db, now, "scheduled", null);
}

export function readSupplierSyncPage(body: Record<string, unknown>, expected: ItemSyncTarget) {
  const target = parseSupplierSyncTarget(body);
  if (JSON.stringify(target) !== JSON.stringify(expected) || !Array.isArray(body.items) || body.items.length > SUPPLIER_SYNC_PAGE_LIMIT
      || (body.fields !== undefined && (!Array.isArray(body.fields) || body.fields.length))
      || (body.warehouses !== undefined && (!Array.isArray(body.warehouses) || body.warehouses.length))
      || body.total !== body.items.length || typeof body.truncated !== "boolean") throw new ErpSyncInputError("ERP 廠商同步批次格式不正確");
  const profiles = body.items.map(row => {
    if (!row || typeof row !== "object" || !Array.isArray(row.fields) || row.fields.length > 80)
      throw new ErpSyncInputError("ERP 廠商同步欄位不正確");
    return parseErpSupplierProfile(row.fields as ErpField[]);
  });
  const codes = profiles.map(supplierCodeOf);
  if (new Set(codes.map(code => code.toUpperCase())).size !== codes.length
      || codes.some((code, i) => i > 0 && codes[i-1].toUpperCase() > code.toUpperCase()))
    throw new ErpSyncInputError("ERP 廠商代號排序或唯一性不正確");
  if ("codes" in expected) {
    if (body.truncated || codes.some(code => !expected.codes.includes(code))) throw new ErpSyncInputError("ERP 廠商同步回傳未要求的廠商代號");
  } else if (codes.some(code => code.toUpperCase() < expected.codeFrom.toUpperCase() || code.toUpperCase() > expected.codeTo.toUpperCase())) {
    throw new ErpSyncInputError("ERP 廠商同步回傳的廠商代號超出範圍");
  }
  if (body.outcome === "FOUND" ? !codes.length : codes.length || body.truncated)
    throw new ErpSyncInputError("ERP 廠商同步狀態不正確");
  return { profiles, codes, truncated: body.truncated };
}

/** Suppliers a range page did not return (?1 run, ?2 run start): still to be asked for by code. */
const CANDIDATES = `SELECT s.id,s.supplier_no FROM supplier_erp_sync_pages p CROSS JOIN json_each(p.codes_json) candidates
  JOIN suppliers s ON s.id=candidates.value WHERE p.run_id=?1 AND s.erp_missing_since IS NULL AND s.erp_synced_at<=?2`;

export async function completeSupplierSyncRun(db: D1Database, id: string, targetJson: string|null, status: string,
  error: string|null, body: Record<string, unknown>, now: string): Promise<D1PreparedStatement[]> {
  const run = await db.prepare("SELECT * FROM supplier_erp_sync_runs WHERE id=? AND status='running'").bind(id).first<SupplierSyncRun>();
  if (!run) throw new ErpSyncInputError("ERP 廠商同步已結束");
  const target = parseSupplierSyncTarget(JSON.parse(targetJson ?? "{}"));
  if (status === "FAILED") return [
    db.prepare("UPDATE supplier_erp_sync_runs SET status='failed',failed_count=failed_count+1,completed_at=?2,error_message=?3 WHERE id=?1")
      .bind(id, now, error ?? "ERP 廠商同步失敗"),
    db.prepare("DELETE FROM supplier_erp_sync_pages WHERE run_id=?").bind(id),
  ];
  const page = readSupplierSyncPage(body, target);
  if (untrustedRead(targetJson, page.codes)) {
    const again = await retryRead(db, id, targetJson, now);
    return again ? [again] : completeSupplierSyncRun(db, id, targetJson, "FAILED", SYNC_UNREADABLE, body, now);
  }
  const counts = (changes: Awaited<ReturnType<typeof supplierMasterStatements>>) =>
    db.prepare(`UPDATE supplier_erp_sync_runs SET read_count=read_count+?2,added_count=added_count+?3,
      updated_count=updated_count+?4,restored_count=restored_count+?5 WHERE id=?1`)
      .bind(id, changes.read, changes.added, changes.updated, changes.restored);
  if ("codes" in target) {
    // 分頁沒回的候選廠商再用廠商代號問一次，ERP 仍查無就列為待確認，由超級管理員決定要不要標成已刪除（使用者 2026-12-29）。
    const changes = await supplierMasterStatements(db, page.profiles, now);
    const returned = new Set(page.codes.map(code => code.toUpperCase()));
    const absent = target.codes.filter(code => !returned.has(code.toUpperCase()));
    return [...changes.statements, counts(changes),
      db.prepare(`INSERT INTO erp_missing_reviews(entity,record_id,missing_since) SELECT DISTINCT 'SUPPLIER',id,?3 FROM (${CANDIDATES})
        WHERE supplier_no IN (SELECT value FROM json_each(?4)) ON CONFLICT DO NOTHING`)
        .bind(id, run.started_at, now, JSON.stringify(absent)),
      db.prepare("UPDATE supplier_erp_sync_runs SET retired_count=retired_count+changes() WHERE id=?1").bind(id),
      db.prepare(`UPDATE supplier_erp_sync_pages SET codes_json=(SELECT json_group_array(c.value) FROM json_each(supplier_erp_sync_pages.codes_json) c
        WHERE c.value NOT IN (SELECT id FROM suppliers WHERE supplier_no IN (SELECT value FROM json_each(?2)))) WHERE run_id=?1`)
        .bind(id, JSON.stringify(target.codes)),
      ...verifyOrFinish(db, id, run.started_at, now)];
  }
  const last = page.codes.at(-1);
  if (page.truncated && (!last || last.toUpperCase() <= target.codeFrom.toUpperCase() || last.toUpperCase() >= target.codeTo.toUpperCase()))
    throw new ErpSyncInputError("ERP 廠商同步接續代號無法前進");
  const first = target.codeFrom === SUPPLIER_SYNC_FIRST_CODE;
  // 接續頁從上一頁最後一個代號開始（含），那家已在上一頁寫過。
  const profiles = page.profiles.filter(profile => first || supplierCodeOf(profile).toUpperCase() !== target.codeFrom.toUpperCase());
  const changes = await supplierMasterStatements(db, profiles, now);
  const upper = page.truncated ? last! : target.codeTo;
  const existing = await db.prepare(`SELECT id,supplier_no FROM suppliers WHERE erp_missing_since IS NULL
    AND supplier_no COLLATE NOCASE>=?1 AND supplier_no COLLATE NOCASE<=?2 AND erp_synced_at<=?3`)
    .bind(target.codeFrom, upper, run.started_at).all<{id: number; supplier_no: string}>();
  const seen = new Set(page.codes.map(code => code.toUpperCase()));
  const missing = existing.results.filter(row => !seen.has(row.supplier_no.toUpperCase())
    && (first || row.supplier_no.toUpperCase() !== target.codeFrom.toUpperCase()));
  const result = [...changes.statements,
    db.prepare("INSERT INTO supplier_erp_sync_pages(run_id,lower_code,upper_code,codes_json) VALUES(?,?,?,?)")
      .bind(id, target.codeFrom, upper, JSON.stringify(missing.map(row => row.id))),
    counts(changes),
  ];
  if (page.truncated) return [...result, queue(db, id, now, null, { codeFrom: last!, codeTo: target.codeTo })];
  return [...result, ...verifyOrFinish(db, id, run.started_at, now)];
}

/** Up to 99 remaining candidates are asked for by 廠商代號 in one job; with none left the run ends. A code the sweep did return goes along as `control` (erp-sync-retry.ts). */
function verifyOrFinish(db: D1Database, id: string, startedAt: string, now: string) {
  const job = crypto.randomUUID(), expires = new Date(Date.parse(now)+60*60000).toISOString();
  return [
    db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
      SELECT ?3,NULL,json_extract(codes,'$[0]'),'SUPPLIER_SYNC',CASE WHEN control IS NULL THEN json_object('codes',json(codes))
        ELSE json_object('codes',json_insert(codes,'$[#]',control),'control',control) END,'QUEUED',?4,?5,?1
      FROM (SELECT json_group_array(supplier_no) codes,count(*) n FROM (SELECT DISTINCT supplier_no FROM (${CANDIDATES})
        ORDER BY upper(supplier_no) LIMIT ${SUPPLIER_SYNC_COMPARE_LIMIT-1})),
        (SELECT (SELECT supplier_no FROM suppliers WHERE erp_missing_since IS NULL AND erp_synced_at IS NOT NULL
          AND id NOT IN (SELECT value FROM supplier_erp_sync_pages p CROSS JOIN json_each(p.codes_json) WHERE p.run_id=?1) ORDER BY id LIMIT 1) control)
      WHERE n>0 AND EXISTS(SELECT 1 FROM supplier_erp_sync_runs WHERE id=?1 AND status='running')`).bind(id, startedAt, job, now, expires),
    db.prepare(`UPDATE supplier_erp_sync_runs SET status='succeeded',completed_at=?2 WHERE id=?1 AND status='running'
      AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?3)`).bind(id, now, job),
    db.prepare("DELETE FROM supplier_erp_sync_pages WHERE run_id=?1 AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?2)").bind(id, job),
  ];
}

export async function supplierSyncRuns(db: D1Database, limit = 10): Promise<SupplierSyncRun[]> {
  return (await db.prepare(`SELECT id,kind,trigger_type,started_at,completed_at,status,read_count,added_count,updated_count,
    retired_count,restored_count,failed_count,error_message FROM supplier_erp_sync_runs ORDER BY started_at DESC,id DESC LIMIT ?`)
    .bind(limit).all<SupplierSyncRun>()).results;
}

/**
 * 單一廠商「立即更新」（比照客戶）：用廠商代號向 ERP 問這一家。不屬於任何一次全量同步，ERP 查無也不標刪除
 * （留給每天的全量同步確認）。同一家已在排隊就沿用那一筆。
 */
export async function queueSupplierRefresh(db: D1Database, supplierId: number, owner: number, now: string) {
  const supplier = await db.prepare("SELECT supplier_no FROM suppliers WHERE id=?").bind(supplierId).first<{supplier_no: string}>();
  if (!supplier) return { error: "NOT_FOUND" as const };
  if (!validItemSyncCode(supplier.supplier_no)) return { error: "NOT_FOUND" as const };
  const agent = await db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version: string|null}>();
  if (!agentSupportsSupplierSync(agent?.agent_version)) return { error: "AGENT_OUTDATED" as const };
  const keyword = JSON.stringify({ codes: [supplier.supplier_no] });
  const waiting = await db.prepare(`SELECT id FROM erp_item_queries WHERE query_type='SUPPLIER_SYNC' AND item_sync_run_id IS NULL
    AND owner_member_id=? AND keyword=? AND status IN ('QUEUED','RUNNING') LIMIT 1`).bind(owner, keyword).first<{id: string}>();
  if (waiting) return { id: waiting.id };
  const id = crypto.randomUUID(), expires = new Date(Date.parse(now)+ERP_QUEUE_WAIT_MS).toISOString();
  await db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
    VALUES(?,?,?,'SUPPLIER_SYNC',?,'QUEUED',?,?,NULL)`).bind(id, owner, supplier.supplier_no, keyword, now, expires).run();
  return { id };
}

/** ERP 回傳單一廠商：照全量同步寫入，並把這家的 ERP 同步時間更新成現在。 */
export async function completeSupplierRefresh(db: D1Database, targetJson: string|null, status: string,
  body: Record<string, unknown>, now: string) {
  const target = parseSupplierSyncTarget(JSON.parse(targetJson ?? "{}"));
  if (!("codes" in target) || target.codes.length !== 1) throw new ErpSyncInputError("廠商同步工作缺少同步紀錄");
  if (status === "FAILED") return [];
  const page = readSupplierSyncPage(body, target);
  if (!page.profiles.length) return [];
  const changes = await supplierMasterStatements(db, page.profiles, now);
  return [...changes.statements,
    db.prepare("UPDATE suppliers SET erp_synced_at=?2 WHERE supplier_no=?1 AND erp_missing_since IS NULL").bind(page.codes[0], now)];
}
