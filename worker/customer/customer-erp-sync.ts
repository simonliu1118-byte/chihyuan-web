import type { ErpField } from "../../shared/erp-item-query";
import { ErpSyncInputError, type ItemSyncTarget } from "../../shared/item-erp-sync";
import {
  agentSupportsCustomerSync,
  CUSTOMER_SYNC_COMPARE_LIMIT, CUSTOMER_SYNC_FIRST_CODE, CUSTOMER_SYNC_LAST_CODE, CUSTOMER_SYNC_PAGE_LIMIT, CUSTOMER_SYNC_TIME,
  customerAddressKey, customerCodeOf, customerPhoneKey, customerRegionCode, erpCustomerContactKeys, parseCustomerSyncTarget, parseErpCustomerProfile, salespersonEmployeeNo,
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
        region: customerRegionCode(profile), owner: salespersonEmployeeNo(profile),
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
      // 地區對不到（E 網路、INT 國際、嘉義分不出市縣）或業務人員對不到唯一一位成員時，保留網站原值。
      statements.push(db.prepare(`INSERT INTO customers(customer_no,short_name,full_name,tax_id,customer_category_id,region_id,
          owner_employee_id,erp_profile_json,erp_synced_at,created_at,updated_at)
        SELECT value->>'code',value->>'shortName',value->>'fullName',value->>'taxId',
          (SELECT id FROM customer_categories WHERE code=value->>'category'),
          (SELECT id FROM regions WHERE code=value->>'region'),
          (SELECT MIN(id) FROM app_members WHERE employee_no=value->>'owner' HAVING count(*)=1),
          value->'profile',?2,?2,?2
        FROM json_each(?1) WHERE true
        ON CONFLICT(customer_no) WHERE customer_no IS NOT NULL DO UPDATE SET
          short_name=excluded.short_name,full_name=excluded.full_name,tax_id=excluded.tax_id,
          customer_category_id=COALESCE(excluded.customer_category_id,customers.customer_category_id),
          region_id=COALESCE(excluded.region_id,customers.region_id),
          owner_employee_id=COALESCE(excluded.owner_employee_id,customers.owner_employee_id),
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
 * Every cron tick: clean up runs whose jobs are gone, start the daily run at 01:30 Taipei, and catch up
 * (at most every 3 hours) when no run has succeeded for 26 hours, so the first sync starts by itself
 * once CY Web and the query program both support it.
 */
export async function scheduleCustomerSync(db: D1Database, time: number) {
  const now = new Date(time).toISOString(), taipei = new Date(time+8*3600000).toISOString();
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
  // leave a job waiting; an admin can still start one by hand from 客戶設定.
  const agent = await db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version: string|null}>();
  if (!agentSupportsCustomerSync(agent?.agent_version)) return;
  const minute = (value: string) => Number(value.slice(0, 2))*60+Number(value.slice(3, 5));
  const distance = minute(taipei.slice(11, 16))-minute(CUSTOMER_SYNC_TIME);
  if (distance >= 0 && distance < 30) {
    await startCustomerSync(db, now, "scheduled", null, taipei.slice(0, 10));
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

/** ERP-managed customers a range page did not return (?1 run, ?2 run start): retire candidates still to confirm. */
const CANDIDATES = `SELECT c.id,c.customer_no FROM customer_erp_sync_pages p CROSS JOIN json_each(p.codes_json) candidates
  JOIN customers c ON c.id=candidates.value WHERE p.run_id=?1 AND c.erp_missing_since IS NULL
    AND c.erp_synced_at IS NOT NULL AND c.erp_synced_at<=?2`;

export async function completeCustomerSyncRun(db: D1Database, id: string, targetJson: string|null, status: string,
  error: string|null, body: Record<string, unknown>, now: string) {
  const run = await db.prepare("SELECT * FROM customer_erp_sync_runs WHERE id=? AND status='running'").bind(id).first<CustomerSyncRun>();
  if (!run) throw new ErpSyncInputError("ERP 客戶同步已結束");
  const target = parseCustomerSyncTarget(JSON.parse(targetJson ?? "{}"));
  if (status === "FAILED") return [
    db.prepare("UPDATE customer_erp_sync_runs SET status='failed',failed_count=failed_count+1,completed_at=?2,error_message=?3 WHERE id=?1")
      .bind(id, now, error ?? "ERP 客戶同步失敗"),
    db.prepare("DELETE FROM customer_erp_sync_pages WHERE run_id=?").bind(id),
  ];
  const page = readCustomerSyncPage(body, target);
  const counts = (changes: Awaited<ReturnType<typeof customerMasterStatements>>) =>
    db.prepare(`UPDATE customer_erp_sync_runs SET read_count=read_count+?2,added_count=added_count+?3,
      updated_count=updated_count+?4,restored_count=restored_count+?5 WHERE id=?1`)
      .bind(id, changes.read, changes.added, changes.updated, changes.restored);
  if ("codes" in target) {
    // 退場確認：分頁沒回的候選客戶再用客戶代號問一次，ERP 仍查無才標成 ERP 已刪除。
    const changes = await customerMasterStatements(db, page.profiles, now);
    const returned = new Set(page.codes.map(code => code.toUpperCase()));
    const absent = target.codes.filter(code => !returned.has(code.toUpperCase()));
    return [...changes.statements, counts(changes),
      db.prepare(`UPDATE customers SET erp_missing_since=?3,revision=revision+1,updated_at=?3,updated_by=NULL
        WHERE customer_no IN (SELECT value FROM json_each(?4)) AND id IN (SELECT id FROM (${CANDIDATES}))`)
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

/** Up to 100 remaining candidates are asked for by 客戶代號 in one job; with none left the run ends. */
function verifyOrFinish(db: D1Database, id: string, startedAt: string, now: string) {
  const job = crypto.randomUUID(), expires = new Date(Date.parse(now)+60*60000).toISOString();
  return [
    db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,item_sync_run_id)
      SELECT ?3,NULL,json_extract(codes,'$[0]'),'CUSTOMER_SYNC',json_object('codes',json(codes)),'QUEUED',?4,?5,?1
      FROM (SELECT json_group_array(customer_no) codes,count(*) n FROM (SELECT DISTINCT customer_no FROM (${CANDIDATES})
        ORDER BY upper(customer_no) LIMIT ${CUSTOMER_SYNC_COMPARE_LIMIT}))
      WHERE n>0 AND EXISTS(SELECT 1 FROM customer_erp_sync_runs WHERE id=?1 AND status='running')`).bind(id, startedAt, job, now, expires),
    db.prepare(`UPDATE customer_erp_sync_runs SET status='succeeded',completed_at=?2 WHERE id=?1 AND status='running'
      AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?3)`).bind(id, now, job),
    db.prepare("DELETE FROM customer_erp_sync_pages WHERE run_id=?1 AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?2)").bind(id, job),
  ];
}

export async function customerSyncRuns(db: D1Database, limit = 10) {
  return (await db.prepare(`SELECT id,kind,trigger_type,started_at,completed_at,status,read_count,added_count,updated_count,
    retired_count,restored_count,failed_count,error_message FROM customer_erp_sync_runs ORDER BY started_at DESC,id DESC LIMIT ?`)
    .bind(limit).all<CustomerSyncRun>()).results;
}
