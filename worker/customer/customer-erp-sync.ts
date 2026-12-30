import { inStartWindow, startDay, syncStart } from "../erp/sync-schedule";
import { erpSalespersonMemberSql } from "./erp-salesperson";
import { ERP_QUEUE_WAIT_MS } from "../erp/full-sync-first";
import { foundAgainStatement } from "../item/erp-missing";
import { SYNC_UNREADABLE, retryRead, untrustedRead } from "../item/erp-sync-retry";
import type { ErpField } from "../../shared/erp-item-query";
import { ErpSyncInputError, validItemSyncCode, type ItemSyncTarget } from "../../shared/item-erp-sync";
import {
  agentSupportsCustomerSync,
  CUSTOMER_SYNC_COMPARE_LIMIT, CUSTOMER_SYNC_FIRST_CODE, CUSTOMER_SYNC_LAST_CODE, CUSTOMER_SYNC_PAGE_LIMIT,
  customerAddressKey, customerCodeOf, erpRegionNameSql, type CustomerSyncCode, customerPhoneKey, erpCustomerContactKeys, parseCustomerSyncTarget, parseErpCustomerProfile,
  type CustomerSyncRun, type ErpCustomerProfile,
} from "../../shared/customer-erp-sync";

/**
 * 客戶由鼎新 ERP 同步（V0.34.22，使用者 2026-12-27），仿商品全量同步（worker/item/item-erp-sync.ts）：
 * COPI01 依客戶代號分頁（每頁 500），全部頁面跑完後，網站上有、ERP 這次沒回的客戶，再用客戶代號問一次，
 * 仍查無才標成「ERP 已刪除」（erp_missing_since，比照商品顯示為停用，資料保留，之後再出現就自動恢復）。
 *
 * 只動 ERP 管理的客戶：
 * - 客戶代號相同的網站客戶，同步時直接併成同一位（ERP 欄位以 ERP 為準），拜訪、報價、聯絡人、備註等網站資料保留。
 * - 沒有客戶代號的客戶只在網站上（業務先記拜訪、報價，第一次叫貨才建進 ERP），同步永遠不碰。
 * - 只有曾由 ERP 同步過的客戶（erp_synced_at 非空）才可能被標成 ERP 已刪除。
 */
const RANGE = { codeFrom: CUSTOMER_SYNC_FIRST_CODE, codeTo: CUSTOMER_SYNC_LAST_CODE };
type Range = typeof RANGE;
type Stored = { id: number; customer_no: string; erp_profile_json: string | null; erp_synced_at: string | null; erp_missing_since: string | null };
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

/** The changed customers of one page, written in one INSERT … ON CONFLICT per ~1.7 MB. ERP keeps its own history: no 修改紀錄. */
export async function customerMasterStatements(db: D1Database, profiles: readonly ErpCustomerProfile[], now: string) {
  const statements: D1PreparedStatement[] = [];
  let added = 0, updated = 0, restored = 0;
  for (let i = 0; i < profiles.length; i += CUSTOMER_SYNC_COMPARE_LIMIT) {
    const page = profiles.slice(i, i+CUSTOMER_SYNC_COMPARE_LIMIT);
    const stored = await db.prepare(`SELECT id,customer_no,erp_profile_json,erp_synced_at,erp_missing_since FROM customers
      WHERE customer_no IN (${page.map(() => "?").join(",")})`).bind(...page.map(customerCodeOf)).all<Stored>();
    const byCode = new Map(stored.results.map(row => [row.customer_no, row]));
    if (stored.results.length) statements.push(foundAgainStatement(db, "CUSTOMER", stored.results.map(row => row.id)));
    statements.push(...await duplicateSiteRowStatements(db, page, byCode, now));
    const writes = [];
    for (const profile of page) {
      const code = customerCodeOf(profile), old = byCode.get(code), json = JSON.stringify(profile);
      if (old && old.erp_synced_at && !old.erp_missing_since && old.erp_profile_json === json) continue;
      const f = profile.fields;
      writes.push({
        code, profile,
        shortName: f.客戶簡稱 || f.客戶全名 || code, fullName: f.客戶全名 ?? null, taxId: f.統一編號 ?? null,
        category: f.型態別 ?? null, categoryName: f.型態簡稱 || f.型態別 || null,
        region: f.通路別 ?? null, regionName: f.通路簡稱 ?? null, department: f.部門別 ?? null, owner: f.業務人員 ?? null,
      });
      if (!old) added++;
      else if (old.erp_missing_since) restored++;
      else updated++;
    }
    if (!writes.length) continue;
    for (const json of jsonBatches(writes)) {
      // 型態別＝網站客戶分類（使用者 2026-12-27）：網站還沒有的分類代號就照 ERP 建一筆。
      statements.push(db.prepare(`INSERT INTO customer_categories(code,name,sort_order,is_active,updated_at)
        SELECT value->>'category',MIN(value->>'categoryName'),0,1,?2 FROM json_each(?1)
        WHERE value->>'category' IS NOT NULL GROUP BY value->>'category' ON CONFLICT(code) DO NOTHING`).bind(json, now));
      statements.push(db.prepare(`INSERT INTO regions(code,name,group_code,sort_order,is_active)
        SELECT value->>'region',${erpRegionNameSql("MIN(value->>'regionName')")},'OTHER',100,1 FROM json_each(?1)
        WHERE value->>'region' IS NOT NULL AND value->>'regionName' IS NOT NULL
          AND NOT EXISTS(SELECT 1 FROM regions WHERE name=${erpRegionNameSql("value->>'regionName'")})
        GROUP BY value->>'region' ON CONFLICT(code) DO NOTHING`).bind(json));
      // 部門別＝負責部門（使用者 2026-12-30）：ERP 只匯出代號，網站還沒有的先用代號當名稱建一筆，名稱在客戶設定改。
      statements.push(db.prepare(`INSERT INTO departments(code,name,sort_order,is_active,updated_at)
        SELECT DISTINCT value->>'department',value->>'department',0,1,?2 FROM json_each(?1)
        WHERE value->>'department' IS NOT NULL ON CONFLICT(code) DO NOTHING`).bind(json, now));
      // 分類、地區、負責部門、負責業務一律照 ERP（使用者 2026-12-27：「ERP有同步就不能自己填」）：ERP 空白或對不到時網站也空白，
      // 在客戶清單標「待補」，到 ERP 補上後下次同步就帶進來；對不到的代號記在同步紀錄（codes_json）。
      statements.push(db.prepare(`INSERT INTO customers(customer_no,short_name,full_name,tax_id,customer_category_id,region_id,
          owner_department_id,owner_employee_id,erp_profile_json,erp_synced_at,created_at,updated_at)
        SELECT value->>'code',value->>'shortName',value->>'fullName',value->>'taxId',
          (SELECT id FROM customer_categories WHERE code=value->>'category'),
          (SELECT id FROM regions WHERE name=${erpRegionNameSql("value->>'regionName'")} ORDER BY id LIMIT 1),
          (SELECT id FROM departments WHERE code=value->>'department'),
          ${erpSalespersonMemberSql("value->>'owner'")},
          value->'profile',?2,?2,?2
        FROM json_each(?1) WHERE true
        ON CONFLICT(customer_no) WHERE customer_no IS NOT NULL DO UPDATE SET
          short_name=excluded.short_name,full_name=excluded.full_name,tax_id=excluded.tax_id,
          customer_category_id=excluded.customer_category_id,region_id=excluded.region_id,
          owner_department_id=excluded.owner_department_id,owner_employee_id=excluded.owner_employee_id,
          erp_profile_json=excluded.erp_profile_json,erp_synced_at=?2,erp_missing_since=NULL,
          revision=customers.revision+1,updated_at=?2,updated_by=NULL`).bind(json, now));
    }
  }
  return { statements, added, updated, restored, read: profiles.length };
}

/**
 * 網站填的電話、傳真、地址與 ERP 完全相同時，同步把網站那筆刪掉，只留 ERP 的（使用者 2026-12-27：「碰到完全相同的就自動取代掉」）。
 * 每次同步都對整頁比一次，不只有變動的客戶，所以網站後來補了一筆一樣的，下次同步也會收掉。聯絡人不刪，只在畫面上不重複顯示。
 */
async function duplicateSiteRowStatements(db: D1Database, page: readonly ErpCustomerProfile[], byCode: ReadonlyMap<string, Stored>, now: string) {
  const owners = new Map<number, ReturnType<typeof erpCustomerContactKeys>>();
  for (const profile of page) {
    const old = byCode.get(customerCodeOf(profile));
    if (old) owners.set(old.id, erpCustomerContactKeys(profile));
  }
  if (!owners.size) return [];
  const ids = JSON.stringify([...owners.keys()]);
  const [phones, addresses] = await Promise.all([
    db.prepare(`SELECT id,customer_id,phone_number,extension,kind FROM customer_phones WHERE customer_id IN (SELECT value FROM json_each(?1))`)
      .bind(ids).all<{ id: number; customer_id: number; phone_number: string; extension: string|null; kind: string }>(),
    db.prepare(`SELECT id,customer_id,address FROM customer_addresses WHERE customer_id IN (SELECT value FROM json_each(?1))`)
      .bind(ids).all<{ id: number; customer_id: number; address: string }>(),
  ]);
  const phoneIds = phones.results.filter(row => {
    const keys = owners.get(row.customer_id)!;
    return (row.kind === "FAX" ? keys.faxes : keys.phones).has(customerPhoneKey(row.phone_number, row.extension ?? ""));
  }).map(row => row.id);
  const addressIds = addresses.results.filter(row => owners.get(row.customer_id)!.addresses.has(customerAddressKey(row.address))).map(row => row.id);
  if (!phoneIds.length && !addressIds.length) return [];
  const touched = JSON.stringify([...new Set([
    ...phones.results.filter(row => phoneIds.includes(row.id)).map(row => row.customer_id),
    ...addresses.results.filter(row => addressIds.includes(row.id)).map(row => row.customer_id)])]);
  return [
    db.prepare("DELETE FROM customer_phones WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(phoneIds)),
    db.prepare("DELETE FROM customer_addresses WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(addressIds)),
    // 有人正開著修改的話，送出時會看到資料已更新，不會把刪掉的那筆又存回去。
    db.prepare("UPDATE customers SET revision=revision+1,updated_at=?2 WHERE id IN (SELECT value FROM json_each(?1))").bind(touched, now),
  ];
}

/**
 * A run's first page waits up to a day for a query program that knows CUSTOMER_SYNC (an older one never claims
 * it), so the first sync starts by itself once the company PC is updated; later pages run while it is active.
 */
function queue(db: D1Database, run: string, now: string, owner: number|null, target: ItemSyncTarget, waitMs = 60*60000) {
  const expires = new Date(Date.parse(now)+waitMs).toISOString();
  const code = "codes" in target ? target.codes[0] : target.codeFrom;
  return db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
    SELECT ?1,?2,?3,'CUSTOMER_SYNC',?4,'QUEUED',?5,?6,id FROM customer_erp_sync_runs WHERE id=?7 AND status='running'`)
    .bind(crypto.randomUUID(), owner, code, JSON.stringify(target), now, expires, run);
}

export async function startCustomerSync(db: D1Database, now: string, trigger: "manual"|"scheduled", owner: number|null,
  day: string|null = null): Promise<string|null> {
  const id = crypto.randomUUID();
  if (day && await db.prepare("SELECT 1 FROM customer_erp_sync_runs WHERE kind='CUSTOMER_SYNC' AND scheduled_day=?").bind(day).first()) return null;
  if (await db.prepare("SELECT 1 FROM customer_erp_sync_runs WHERE kind='CUSTOMER_SYNC' AND status='running'").first()) return null;
  const result = await db.batch([
    db.prepare(`INSERT INTO customer_erp_sync_runs(id,kind,trigger_type,scheduled_day,started_at,status)
      VALUES(?,'CUSTOMER_SYNC',?,?,?,'running') ON CONFLICT DO NOTHING`).bind(id, trigger, day, now),
    queue(db, id, now, owner, RANGE as Range, 24*3600000),
  ]);
  return result[0].meta.changes === 1 ? id : null;
}

/**
 * Every cron tick: clean up runs whose jobs are gone, start the daily run at its set time (default 01:30 Taipei), and catch up
 * (at most every 3 hours) when no run has succeeded for 26 hours, so the first sync starts by itself
 * once CY Web and the query program both support it.
 */
export async function scheduleCustomerSync(db: D1Database, time: number) {
  const now = new Date(time).toISOString();
  const orphaned = await db.prepare(`SELECT id FROM customer_erp_sync_runs WHERE status='running'
    AND NOT EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=customer_erp_sync_runs.id
      AND q.status IN ('QUEUED','RUNNING'))`).all<{id: string}>();
  if (orphaned.results.length) {
    const ids = JSON.stringify(orphaned.results.map(row => row.id));
    await db.batch([
      db.prepare(`UPDATE customer_erp_sync_runs SET status='failed',completed_at=?1,error_message='ERP 同步工作已中斷'
        WHERE id IN (SELECT value FROM json_each(?2)) AND status='running'
          AND NOT EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=customer_erp_sync_runs.id AND q.status IN ('QUEUED','RUNNING'))`).bind(now, ids),
      db.prepare(`DELETE FROM customer_erp_sync_pages WHERE run_id IN
        (SELECT id FROM customer_erp_sync_runs WHERE id IN (SELECT value FROM json_each(?1)) AND status='failed')`).bind(ids),
    ]);
  }
  // Until the company PC runs a query program that can sync customers, scheduling a run would only
  // leave a job waiting; an admin can still start one by hand from 帳號與系統 › ERP 連線.
  const agent = await db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version: string|null}>();
  if (!agentSupportsCustomerSync(agent?.agent_version)) return;
  const { time: start } = await syncStart(db, "CUSTOMER");
  if (inStartWindow(start, time)) {
    await startCustomerSync(db, now, "scheduled", null, startDay(start, time));
    return;
  }
  const recent = await db.prepare(`SELECT
      (SELECT MAX(completed_at) FROM customer_erp_sync_runs WHERE kind='CUSTOMER_SYNC' AND status='succeeded') succeeded,
      (SELECT MAX(started_at) FROM customer_erp_sync_runs WHERE kind='CUSTOMER_SYNC') started`).first<{succeeded: string|null; started: string|null}>();
  if ((!recent?.succeeded || time-Date.parse(recent.succeeded) >= RETRY_AFTER_MS)
      && (!recent?.started || time-Date.parse(recent.started) >= RETRY_GAP_MS))
    await startCustomerSync(db, now, "scheduled", null);
}

export function readCustomerSyncPage(body: Record<string, unknown>, expected: ItemSyncTarget) {
  const target = parseCustomerSyncTarget(body);
  if (JSON.stringify(target) !== JSON.stringify(expected) || !Array.isArray(body.items) || body.items.length > CUSTOMER_SYNC_PAGE_LIMIT
      || (body.fields !== undefined && (!Array.isArray(body.fields) || body.fields.length))
      || (body.warehouses !== undefined && (!Array.isArray(body.warehouses) || body.warehouses.length))
      || body.total !== body.items.length || typeof body.truncated !== "boolean") throw new ErpSyncInputError("ERP 客戶同步批次格式不正確");
  const profiles = body.items.map(row => {
    if (!row || typeof row !== "object" || !Array.isArray(row.fields) || row.fields.length > 120)
      throw new ErpSyncInputError("ERP 客戶同步欄位不正確");
    return parseErpCustomerProfile(row.fields as ErpField[]);
  });
  const codes = profiles.map(customerCodeOf);
  if (new Set(codes.map(code => code.toUpperCase())).size !== codes.length
      || codes.some((code, i) => i > 0 && codes[i-1].toUpperCase() > code.toUpperCase()))
    throw new ErpSyncInputError("ERP 客戶代號排序或唯一性不正確");
  if ("codes" in expected) {
    if (body.truncated || codes.some(code => !expected.codes.includes(code))) throw new ErpSyncInputError("ERP 客戶同步回傳未要求的客戶代號");
  } else if (codes.some(code => code.toUpperCase() < expected.codeFrom.toUpperCase() || code.toUpperCase() > expected.codeTo.toUpperCase())) {
    throw new ErpSyncInputError("ERP 客戶同步回傳的客戶代號超出範圍");
  }
  if (body.outcome === "FOUND" ? !codes.length : codes.length || body.truncated)
    throw new ErpSyncInputError("ERP 客戶同步狀態不正確");
  return { profiles, codes, truncated: body.truncated };
}

/** ERP-managed customers a range page did not return (?1 run, ?2 run start): still to be asked for by code. */
const CANDIDATES = `SELECT c.id,c.customer_no FROM customer_erp_sync_pages p CROSS JOIN json_each(p.codes_json) candidates
  JOIN customers c ON c.id=candidates.value WHERE p.run_id=?1 AND c.erp_missing_since IS NULL
    AND c.erp_synced_at IS NOT NULL AND c.erp_synced_at<=?2`;

export async function completeCustomerSyncRun(db: D1Database, id: string, targetJson: string|null, status: string,
  error: string|null, body: Record<string, unknown>, now: string): Promise<D1PreparedStatement[]> {
  const run = await db.prepare("SELECT * FROM customer_erp_sync_runs WHERE id=? AND status='running'").bind(id).first<CustomerSyncRun>();
  if (!run) throw new ErpSyncInputError("ERP 客戶同步已結束");
  const target = parseCustomerSyncTarget(JSON.parse(targetJson ?? "{}"));
  if (status === "FAILED") return [
    db.prepare("UPDATE customer_erp_sync_runs SET status='failed',failed_count=failed_count+1,completed_at=?2,error_message=?3 WHERE id=?1")
      .bind(id, now, error ?? "ERP 客戶同步失敗"),
    db.prepare("DELETE FROM customer_erp_sync_pages WHERE run_id=?").bind(id),
  ];
  const page = readCustomerSyncPage(body, target);
  if (untrustedRead(targetJson, page.codes)) {
    const again = await retryRead(db, id, targetJson, now);
    return again ? [again] : completeCustomerSyncRun(db, id, targetJson, "FAILED", SYNC_UNREADABLE, body, now);
  }
  const counts = (changes: Awaited<ReturnType<typeof customerMasterStatements>>) =>
    db.prepare(`UPDATE customer_erp_sync_runs SET read_count=read_count+?2,added_count=added_count+?3,
      updated_count=updated_count+?4,restored_count=restored_count+?5 WHERE id=?1`)
      .bind(id, changes.read, changes.added, changes.updated, changes.restored);
  if ("codes" in target) {
    // 分頁沒回的候選客戶再用客戶代號問一次，ERP 仍查無就列為待確認，由超級管理員決定要不要標成已刪除（使用者 2026-12-29）。
    const changes = await customerMasterStatements(db, page.profiles, now);
    const returned = new Set(page.codes.map(code => code.toUpperCase()));
    const absent = target.codes.filter(code => !returned.has(code.toUpperCase()));
    return [...changes.statements, counts(changes),
      db.prepare(`INSERT INTO erp_missing_reviews(entity,record_id,missing_since) SELECT DISTINCT 'CUSTOMER',id,?3 FROM (${CANDIDATES})
        WHERE customer_no IN (SELECT value FROM json_each(?4)) ON CONFLICT DO NOTHING`)
        .bind(id, run.started_at, now, JSON.stringify(absent)),
      db.prepare("UPDATE customer_erp_sync_runs SET retired_count=retired_count+changes() WHERE id=?1").bind(id),
      db.prepare(`UPDATE customer_erp_sync_pages SET codes_json=(SELECT json_group_array(c.value) FROM json_each(customer_erp_sync_pages.codes_json) c
        WHERE c.value NOT IN (SELECT id FROM customers WHERE customer_no IN (SELECT value FROM json_each(?2)))) WHERE run_id=?1`)
        .bind(id, JSON.stringify(target.codes)),
      ...verifyOrFinish(db, id, run.started_at, now)];
  }
  const last = page.codes.at(-1);
  if (page.truncated && (!last || last.toUpperCase() <= target.codeFrom.toUpperCase() || last.toUpperCase() >= target.codeTo.toUpperCase()))
    throw new ErpSyncInputError("ERP 客戶同步接續代號無法前進");
  const first = target.codeFrom === CUSTOMER_SYNC_FIRST_CODE;
  // 接續頁從上一頁最後一個代號開始（含），那位已在上一頁寫過。
  const profiles = page.profiles.filter(profile => first || customerCodeOf(profile).toUpperCase() !== target.codeFrom.toUpperCase());
  const changes = await customerMasterStatements(db, profiles, now);
  const upper = page.truncated ? last! : target.codeTo;
  const existing = await db.prepare(`SELECT id,customer_no FROM customers WHERE erp_missing_since IS NULL AND erp_synced_at IS NOT NULL
    AND customer_no COLLATE NOCASE>=?1 AND customer_no COLLATE NOCASE<=?2 AND erp_synced_at<=?3`)
    .bind(target.codeFrom, upper, run.started_at).all<{id: number; customer_no: string}>();
  const seen = new Set(page.codes.map(code => code.toUpperCase()));
  // The previous page owns the seam; a later export omitting its inclusive cursor cannot retire it.
  const missing = existing.results.filter(row => !seen.has(row.customer_no.toUpperCase())
    && (first || row.customer_no.toUpperCase() !== target.codeFrom.toUpperCase()));
  const result = [...changes.statements,
    db.prepare("INSERT INTO customer_erp_sync_pages(run_id,lower_code,upper_code,codes_json) VALUES(?,?,?,?)")
      .bind(id, target.codeFrom, upper, JSON.stringify(missing.map(row => row.id))),
    counts(changes),
  ];
  if (page.truncated) return [...result, queue(db, id, now, null, { codeFrom: last!, codeTo: target.codeTo })];
  return [...result, ...verifyOrFinish(db, id, run.started_at, now)];
}

/**
 * 同步成功時目前 ERP 客戶的業務人員／型態別／通路別各代號與客戶數，及對不對得到網站成員、客戶分類、地區（V0.34.29，
 * 使用者 2026-12-27：「以後同步有碰到新的沒對照的再跟我說」）。migration 0117 用同一段替上一次同步補基準。
 */
export const CUSTOMER_SYNC_CODES_SQL = `WITH c AS (SELECT json_extract(erp_profile_json,'$.fields') f FROM customers
      WHERE erp_synced_at IS NOT NULL AND erp_missing_since IS NULL),
    codes AS (
      SELECT '業務人員' field,trim(f->>'業務人員') code,count(*) n,NULL name FROM c WHERE trim(coalesce(f->>'業務人員',''))<>'' GROUP BY 2
      UNION ALL SELECT '型態別',trim(f->>'型態別'),count(*),NULL FROM c WHERE trim(coalesce(f->>'型態別',''))<>'' GROUP BY 2
      UNION ALL SELECT '通路別',trim(f->>'通路別'),count(*),max(f->>'通路簡稱') FROM c WHERE trim(coalesce(f->>'通路別',''))<>'' GROUP BY 2)
  SELECT coalesce(json_group_array(json_object('field',field,'code',code,'count',n,'mapped',CASE field
      WHEN '業務人員' THEN (${erpSalespersonMemberSql("codes.code")} IS NOT NULL OR EXISTS(SELECT 1 FROM erp_salesperson_codes s WHERE s.code=upper(codes.code)))
      WHEN '型態別' THEN EXISTS(SELECT 1 FROM customer_categories WHERE customer_categories.code=codes.code)
      ELSE EXISTS(SELECT 1 FROM regions WHERE regions.name=${erpRegionNameSql("codes.name")}) END)),'[]')
  FROM (SELECT * FROM codes ORDER BY field,code) codes`;

/** 分類、地區、負責部門、負責業務照 ERP 的對照（與寫入客戶時同一套）；customers 這列的 ERP 欄位用 erp_profile_json 取。 */
const field = (name: string) => `json_extract(customers.erp_profile_json,'$.fields.${name}')`;
const MAPPED = {
  category: `(SELECT id FROM customer_categories WHERE code=${field("型態別")})`,
  region: `(SELECT id FROM regions WHERE name=${erpRegionNameSql(field("通路簡稱"))} ORDER BY id LIMIT 1)`,
  department: `(SELECT id FROM departments WHERE code=${field("部門別")})`,
  owner: erpSalespersonMemberSql(field("業務人員")),
};

/** Up to 99 remaining candidates are asked for by 客戶代號 in one job; with none left the run ends. A code the sweep did return goes along as `control` (erp-sync-retry.ts). */
function verifyOrFinish(db: D1Database, id: string, startedAt: string, now: string) {
  const job = crypto.randomUUID(), expires = new Date(Date.parse(now)+60*60000).toISOString();
  return [
    db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
      SELECT ?3,NULL,json_extract(codes,'$[0]'),'CUSTOMER_SYNC',CASE WHEN control IS NULL THEN json_object('codes',json(codes))
        ELSE json_object('codes',json_insert(codes,'$[#]',control),'control',control) END,'QUEUED',?4,?5,?1
      FROM (SELECT json_group_array(customer_no) codes,count(*) n FROM (SELECT DISTINCT customer_no FROM (${CANDIDATES})
        ORDER BY upper(customer_no) LIMIT ${CUSTOMER_SYNC_COMPARE_LIMIT-1})),
        (SELECT (SELECT customer_no FROM customers WHERE erp_missing_since IS NULL AND erp_synced_at IS NOT NULL
          AND id NOT IN (SELECT value FROM customer_erp_sync_pages p CROSS JOIN json_each(p.codes_json) WHERE p.run_id=?1) ORDER BY id LIMIT 1) control)
      WHERE n>0 AND EXISTS(SELECT 1 FROM customer_erp_sync_runs WHERE id=?1 AND status='running')`).bind(id, startedAt, job, now, expires),
    db.prepare(`UPDATE customer_erp_sync_runs SET status='succeeded',completed_at=?2 WHERE id=?1 AND status='running'
      AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?3)`).bind(id, now, job),
    // ERP 改了型態簡稱，網站的分類名稱跟著改（使用者 2026-12-30）；同一代號有兩種簡稱時不動。
    db.prepare(`UPDATE customer_categories SET name=erp.name,updated_at=?2 FROM (SELECT ${field("型態別")} code,min(${field("型態簡稱")}) name FROM customers
        WHERE erp_synced_at IS NOT NULL AND erp_missing_since IS NULL GROUP BY 1 HAVING count(DISTINCT ${field("型態簡稱")})=1) erp
      WHERE customer_categories.code=erp.code AND customer_categories.name<>erp.name
        AND EXISTS(SELECT 1 FROM customer_erp_sync_runs WHERE id=?1 AND status='succeeded' AND completed_at=?2)`).bind(id, now),
    db.prepare(`INSERT INTO departments(code,name,sort_order,is_active,updated_at) SELECT DISTINCT ${field("部門別")},${field("部門別")},0,1,?2 FROM customers
      WHERE erp_synced_at IS NOT NULL AND erp_missing_since IS NULL AND ${field("部門別")} IS NOT NULL
        AND EXISTS(SELECT 1 FROM customer_erp_sync_runs WHERE id=?1 AND status='succeeded' AND completed_at=?2) ON CONFLICT(code) DO NOTHING`).bind(id, now),
    // 沒變動的客戶同步時會跳過；網站這邊的對照（新成員、新地區）改了，最後統一重算一次，只寫有差的客戶。
    db.prepare(`UPDATE customers SET customer_category_id=${MAPPED.category},region_id=${MAPPED.region},owner_department_id=${MAPPED.department},owner_employee_id=${MAPPED.owner},
        revision=revision+1,updated_at=?2
      WHERE erp_synced_at IS NOT NULL AND erp_missing_since IS NULL
        AND (customer_category_id IS NOT ${MAPPED.category} OR region_id IS NOT ${MAPPED.region} OR owner_department_id IS NOT ${MAPPED.department} OR owner_employee_id IS NOT ${MAPPED.owner})
        AND EXISTS(SELECT 1 FROM customer_erp_sync_runs WHERE id=?1 AND status='succeeded' AND completed_at=?2)`).bind(id, now),
    db.prepare(`UPDATE customer_erp_sync_runs SET codes_json=(${CUSTOMER_SYNC_CODES_SQL})
      WHERE id=?1 AND status='succeeded' AND completed_at=?2`).bind(id, now),
    db.prepare("DELETE FROM customer_erp_sync_pages WHERE run_id=?1 AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?2)").bind(id, job),
  ];
}

export async function customerSyncRuns(db: D1Database, limit = 10): Promise<CustomerSyncRun[]> {
  const rows = (await db.prepare(`SELECT id,kind,trigger_type,started_at,completed_at,status,read_count,added_count,updated_count,
    retired_count,restored_count,failed_count,error_message,codes_json FROM customer_erp_sync_runs ORDER BY started_at DESC,id DESC LIMIT ?`)
    .bind(limit).all<Omit<CustomerSyncRun, "codes"> & { codes_json: string | null }>()).results;
  // 同步後才在「業務代號」設定的，馬上算對得到。
  const known = new Set((await db.prepare("SELECT code FROM erp_salesperson_codes").all<{ code: string }>()).results.map(row => row.code));
  return rows.map(({ codes_json, ...run }) => ({ ...run,
    codes: codes_json ? (JSON.parse(codes_json) as { field: CustomerSyncCode["field"]; code: string; count: number; mapped: number }[])
      .map(row => ({ field: row.field, code: row.code, count: row.count, mapped: Boolean(row.mapped) || (row.field === "業務人員" && known.has(row.code.toUpperCase())) })) : null }));
}

/**
 * 單一客戶「立即更新」（V0.34.29，使用者 2026-12-27：客戶頁要跟商品頁一樣）：用客戶代號向 ERP 問這一位，
 * 跟全量同步的退場確認是同一種查詢，公司電腦的查詢程式不必改。不屬於任何一次全量同步，ERP 查無也不標刪除
 * （留給每天的全量同步確認）。同一位客戶已在排隊就沿用那一筆。
 */
export async function queueCustomerRefresh(db: D1Database, customerId: number, owner: number, now: string) {
  const customer = await db.prepare("SELECT customer_no FROM customers WHERE id=?").bind(customerId).first<{customer_no: string|null}>();
  if (!customer) return { error: "NOT_FOUND" as const };
  if (!customer.customer_no || !validItemSyncCode(customer.customer_no)) return { error: "NO_CODE" as const };
  const agent = await db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version: string|null}>();
  if (!agentSupportsCustomerSync(agent?.agent_version)) return { error: "AGENT_OUTDATED" as const };
  const keyword = JSON.stringify({ codes: [customer.customer_no] });
  const waiting = await db.prepare(`SELECT id FROM erp_item_queries WHERE query_type='CUSTOMER_SYNC' AND item_sync_run_id IS NULL
    AND owner_member_id=? AND keyword=? AND status IN ('QUEUED','RUNNING') LIMIT 1`).bind(owner, keyword).first<{id: string}>();
  if (waiting) return { id: waiting.id };
  const id = crypto.randomUUID(), expires = new Date(Date.parse(now)+ERP_QUEUE_WAIT_MS).toISOString();
  await db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
    VALUES(?,?,?,'CUSTOMER_SYNC',?,'QUEUED',?,?,NULL)`).bind(id, owner, customer.customer_no, keyword, now, expires).run();
  return { id };
}

/** ERP 回傳單一客戶：照全量同步寫入，再重算分類、地區、負責業務，並把這位的 ERP 同步時間更新成現在。 */
export async function completeCustomerRefresh(db: D1Database, targetJson: string|null, status: string,
  body: Record<string, unknown>, now: string) {
  const target = parseCustomerSyncTarget(JSON.parse(targetJson ?? "{}"));
  if (!("codes" in target) || target.codes.length !== 1) throw new ErpSyncInputError("客戶同步工作缺少同步紀錄");
  if (status === "FAILED") return [];
  const page = readCustomerSyncPage(body, target);
  if (!page.profiles.length) return [];
  const changes = await customerMasterStatements(db, page.profiles, now);
  return [...changes.statements,
    db.prepare(`UPDATE customers SET customer_category_id=${MAPPED.category},region_id=${MAPPED.region},owner_employee_id=${MAPPED.owner},
        revision=revision+1,updated_at=?2
      WHERE customer_no=?1 AND erp_synced_at IS NOT NULL AND erp_missing_since IS NULL
        AND (customer_category_id IS NOT ${MAPPED.category} OR region_id IS NOT ${MAPPED.region} OR owner_employee_id IS NOT ${MAPPED.owner})`)
      .bind(page.codes[0], now),
    db.prepare("UPDATE customers SET erp_synced_at=?2 WHERE customer_no=?1 AND erp_missing_since IS NULL").bind(page.codes[0], now),
  ];
}
