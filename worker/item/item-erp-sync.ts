import type { ErpField } from "../../shared/erp-item-query";
import {
  ErpSyncInputError, ERP_WAREHOUSE_SETTING_FIELDS, ITEM_DETAIL_DEFAULT_LIMIT, ITEM_DETAIL_DEFAULT_TIME, ITEM_RECHECK_LIMIT, ITEM_SYNC_COMPARE_LIMIT,
  ITEM_SYNC_FIRST_CODE, ITEM_SYNC_LAST_CODE, ITEM_SYNC_PAGE_LIMIT, erpComparable, erpProfileValue,
  parseErpItemProfile, parseItemSyncTarget, parseWarehouseSettings,
  type ErpItemProfile, type ItemSyncRun, type ItemSyncTarget,
} from "../../shared/item-erp-sync";
import { nameTagDetectionStatements } from "./item-name-tags";
import { foundAgainStatement } from "./erp-missing";
import { SYNC_UNREADABLE, retryRead, untrustedRead } from "./erp-sync-retry";

const RECHECK_UNREADABLE = "有幾批 ERP 沒有回覆，可以再按一次";
const RANGE = { codeFrom: ITEM_SYNC_FIRST_CODE, codeTo: ITEM_SYNC_LAST_CODE };
type Range = typeof RANGE;
type Run = ItemSyncRun & {work_json: string | null};
type Stored = {
  id: number; item_no: string; name: string; base_unit: string; spec: string | null; cost:number|null; store_price:number|null;
  erp_profile_json: string | null; erp_missing_since: string | null;
};
const emptyProfile = (): ErpItemProfile => ({version: 1, fields: {}});
/** 庫別輪替: a stuck ERP screen (ERP_STATE) is tried this many times in all, this far apart. */
export const ITEM_DETAIL_STUCK_ATTEMPTS = 3;
export const ITEM_DETAIL_RETRY_WAIT_MS = 10*60000;
const codeOf = (profile: ErpItemProfile) => erpProfileValue(profile.fields.品號);
const encoder = new TextEncoder();

function jsonBatches(rows: readonly unknown[]): string[] {
  const batches:string[]=[];
  let current:string[] = [], bytes=2;
  for(const row of rows){
    const json=JSON.stringify(row), count=encoder.encode(json).byteLength+1;
    if(current.length && bytes+count > 1700000) {
      batches.push("["+current.join(",")+"]");
      bytes=2;
      current=[];
    }
    current.push(json);
    bytes+=count;
  }
  if(current.length)batches.push("["+current.join(",")+"]");
  return batches;
}

function compareProfile(old: Stored | undefined, incoming: ErpItemProfile) {
  const prior = old?.erp_profile_json ? JSON.parse(old.erp_profile_json) as ErpItemProfile : emptyProfile();
  const profile: ErpItemProfile = {version: 1, fields: {...prior.fields}};
  let changed = !old?.erp_profile_json;
  for (const key of Object.keys(incoming.fields) as (keyof ErpItemProfile["fields"])[]) {
    const before = prior.fields[key], after = incoming.fields[key];
    if (Object.hasOwn(prior.fields,key) && erpComparable(key,before) === erpComparable(key,after)) continue;
    profile.fields[key] = after;
    changed = true;
  }
  if (old?.erp_missing_since) changed = true;
  // ERP is the source of truth and keeps its own history: syncing writes no 修改紀錄 (user 2026-12-09).
  return {profile, changed};
}

function scaled4(value: string): number | null {
  if (!value || value.startsWith("-")) return null;
  const [whole,fraction=""] = value.split(".");
  const digits = fraction.padEnd(5,"0");
  const scaled = BigInt(whole) * 10000n + BigInt(digits.slice(0,4)) + (Number(digits[4]) >= 5 ? 1n : 0n);
  return scaled <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(scaled) : null;
}
const scaledCost = (profile: ErpItemProfile) => scaled4(erpComparable("標準進價",profile.fields.標準進價));
/** 門市價 follows ERP 售價定價一 (ERP→POS setting); empty, 0 or negative means no 門市價. */
function scaledStorePrice(profile: ErpItemProfile): number | null {
  const scaled = scaled4(erpComparable("售價定價一",profile.fields.售價定價一));
  return scaled ? scaled : null;
}

export async function itemMasterStatements(db: D1Database, profiles: readonly ErpItemProfile[], now: string) {
  const statements: D1PreparedStatement[] = [];
  let added = 0, updated = 0, restored = 0;
  const writtenNames: string[] = [], known: number[] = [];
  for (let i=0;i<profiles.length;i+=ITEM_SYNC_COMPARE_LIMIT) {
    const page = profiles.slice(i,i+ITEM_SYNC_COMPARE_LIMIT);
    const stored = await db.prepare(`SELECT id,item_no,name,base_unit,spec,cost,store_price,erp_profile_json,erp_missing_since
      FROM items WHERE item_no IN (${page.map(()=>"?").join(",")})`).bind(...page.map(codeOf)).all<Stored>();
    const byCode = new Map(stored.results.map(row=>[row.item_no,row]));
    known.push(...stored.results.map(row=>row.id));
    const writes = [];
    for (const incoming of page) {
      const code = codeOf(incoming), old = byCode.get(code);
      const {profile,changed} = compareProfile(old,incoming);
      const storePrice = Object.hasOwn(profile.fields,"售價定價一") ? scaledStorePrice(profile) : old?.store_price ?? null;
      // Backfill 門市價 for items whose ERP profile is unchanged but whose stored 門市價 differs.
      if (!changed && old && (old.store_price ?? null) === storePrice) continue;
      const value = (key: keyof ErpItemProfile["fields"]) => erpProfileValue(profile.fields[key]);
      const name = value("品名") || old?.name, unit = value("單位") || old?.base_unit;
      if (!name || !unit || name.length>240 || unit.length>40 || value("規格").length>500)
        throw new ErpSyncInputError("ERP 品名、規格或單位格式不正確");
      const tax = profile.fields.應稅否;
      const taxCode = typeof tax === "object" ? tax.code : "";
      writes.push({
        code,name,unit,spec: Object.hasOwn(profile.fields,"規格") ? value("規格") || null : old?.spec ?? null,
        barcode:value("條碼編號")||null,category:value("商品分類")||null,categoryName:value("商品分類名稱")||null,
        supplier:value("主供應商")||null,supplierName:value("主供應商名稱")||null,price:value("標準售價")||null,
        attribute:value("品號屬性")||null,profile,
        cost:Object.hasOwn(profile.fields,"標準進價")?scaledCost(profile):old?.cost??null,
        storePrice,
        tax:taxCode==="1"?"exclusive":taxCode==="2"||taxCode==="3"?"no_tax":null,
      });
      if (!old) added++;
      else if (old.erp_missing_since) restored++;
      else updated++;
    }
    if (!writes.length) continue;
    for (const row of writes) writtenNames.push(row.name);
    for(const json of jsonBatches(writes)) statements.push(db.prepare(`INSERT INTO items(item_no,name,base_unit,spec,erp_barcode,erp_category_code,erp_category_name,
      erp_supplier_code,erp_supplier_name,erp_standard_price,erp_item_attribute,erp_profile_json,erp_synced_at,cost,store_price,cost_tax_mode,created_at,updated_at)
      SELECT value->>'code',value->>'name',value->>'unit',value->>'spec',value->>'barcode',value->>'category',value->>'categoryName',
        value->>'supplier',value->>'supplierName',value->>'price',value->>'attribute',value->'profile',?2,value->>'cost',value->>'storePrice',value->>'tax',?2,?2
      FROM json_each(?1) WHERE true ON CONFLICT(item_no) DO UPDATE SET name=excluded.name,base_unit=excluded.base_unit,spec=excluded.spec,
        erp_barcode=excluded.erp_barcode,erp_category_code=excluded.erp_category_code,erp_category_name=excluded.erp_category_name,
        erp_supplier_code=excluded.erp_supplier_code,erp_supplier_name=excluded.erp_supplier_name,erp_standard_price=excluded.erp_standard_price,
        erp_item_attribute=excluded.erp_item_attribute,erp_profile_json=excluded.erp_profile_json,erp_synced_at=?2,cost=excluded.cost,store_price=excluded.store_price,
        cost_tax_mode=COALESCE(items.cost_tax_mode,excluded.cost_tax_mode),
        is_active=CASE WHEN items.erp_missing_since IS NULL THEN items.is_active ELSE 1 END, erp_missing_since=NULL,
        revision=items.revision+1,updated_at=?2,updated_by=NULL`).bind(json,now));
    const newCodes = writes.filter(row=>!byCode.has(row.code)).map(row=>row.code);
    if (newCodes.length) statements.push(db.prepare(`INSERT INTO item_erp_detail_checks(item_id)
      SELECT i.id FROM json_each(?1) codes JOIN items i ON i.item_no=codes.value
      WHERE NOT EXISTS(SELECT 1 FROM item_erp_detail_checks c WHERE c.item_id=i.id)`)
      .bind(JSON.stringify(newCodes)));
  }
  if (known.length) statements.push(foundAgainStatement(db,"ITEM",known));
  // 品名標籤偵測（V0.33.22）：用這批剛寫入的品名，新標籤成待確認並通知；接在商品寫入之後同一批。
  statements.push(...await nameTagDetectionStatements(db, writtenNames, now));
  return {statements, added, updated, restored, read:profiles.length};
}

export function warehouseStatements(db: D1Database, code: string, warehouseFields: readonly ErpField[][], now: string,single=false) {
  const rows = warehouseFields.map(parseWarehouseSettings);
  if (new Set(rows.map(row=>row.庫別)).size !== rows.length) throw new ErpSyncInputError("ERP 庫別重複");
  const writes = rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,erpComparable(key,value)])));
  const keys = ERP_WAREHOUSE_SETTING_FIELDS.slice(1);
  const columns = ["warehouse_name","warehouse_kind","location","safety_stock","reorder_point","economic_quantity",
    "last_count_date","last_in_date","last_out_date"];
  // Missing field values from older Agents retain existing settings. The row timestamp changes only on a data change.
  const merge = columns.map(column=>`COALESCE(excluded.${column},item_erp_warehouses.${column})`);
  return [
    ...(writes.length ? [db.prepare(`INSERT INTO item_erp_warehouses(item_id,warehouse_code,${columns.join(",")},read_at)
      SELECT i.id, row.value->>'庫別',${keys.map(k=>`row.value->>'${k}'`).join(",")},?3
      FROM items i CROSS JOIN json_each(?2) row WHERE i.item_no=?1
      ON CONFLICT(item_id,warehouse_code) DO UPDATE SET ${columns.map((c,i)=>`${c}=${merge[i]}`).join(",")},read_at=?3
      WHERE ${columns.map((c,i)=>`item_erp_warehouses.${c} IS NOT ${merge[i]}`).join(" OR ")}`).bind(code,JSON.stringify(writes),now)] : []),
    db.prepare(`INSERT INTO item_erp_detail_checks(item_id,checked_at,attempted_at,header_checked_at)
      SELECT id,?2,?2,CASE WHEN ?3 THEN ?2 ELSE '' END FROM items WHERE item_no=?1
      ON CONFLICT(item_id) DO UPDATE SET checked_at=?2,attempted_at=?2,
        header_checked_at=CASE WHEN ?3 THEN ?2 ELSE item_erp_detail_checks.header_checked_at END`).bind(code,now,single?1:0),
  ];
}

/** 批號庫存（V0.34.48）。managed 為 null＝舊版 Agent 沒有回報，保留原資料。 */
export interface ErpBatchReport { managed: boolean|null; rows: readonly ErpField[][] }
export function batchStatements(db: D1Database, code: string, report: ErpBatchReport|undefined, now: string): D1PreparedStatement[] {
  if (report?.managed == null) return [];
  if (!report.managed) return [db.prepare("DELETE FROM item_erp_batches WHERE item_id=(SELECT id FROM items WHERE item_no=?)").bind(code)];
  const rows = report.rows.map(row=>{
    const value = (name: string)=>row.find(field=>field.name===name)?.value.trim() ?? "";
    return {batchNo:value("批號"),quantity:value("庫存數量"),inDate:value("入庫日"),expiryDate:value("有效日期")};
  });
  return [db.prepare(`INSERT INTO item_erp_batches(item_id,rows_json,read_at) SELECT id,?2,?3 FROM items WHERE item_no=?1
    ON CONFLICT(item_id) DO UPDATE SET rows_json=excluded.rows_json,read_at=excluded.read_at`).bind(code,JSON.stringify(rows),now)];
}

/** 批號管理代碼不是 N（與公司電腦程式的判斷相同）。 */
const BATCH_MANAGED = `COALESCE(json_extract(i.erp_profile_json,'$.fields."批號管理".code'),'N')<>'N'`;
const ROTATABLE = `i.is_active=1 AND length(i.item_no) BETWEEN 1 AND 40 AND i.item_no NOT GLOB '*[^!-~]*' AND instr(i.item_no,char(39))=0`;
/** 批號商品還沒讀過批號，或讀過之後 ERP 資料（含庫存數量）有變動；erp_synced_at 只在有變動時更新。 */
const BATCH_CHANGED = `(${BATCH_MANAGED} AND (b.item_id IS NULL OR i.erp_synced_at>b.read_at))`;
/** 有變動的批號商品當晚更新，不佔輪替上限；沒變動的跟其他商品一起輪替（使用者 2026-12-29）。 */
const batchManagedByAge = (db:D1Database) => db.prepare(`
  SELECT i.item_no FROM items i JOIN item_erp_detail_checks c ON c.item_id=i.id LEFT JOIN item_erp_batches b ON b.item_id=i.id
  WHERE ${ROTATABLE} AND ${BATCH_CHANGED} ORDER BY c.attempted_at,c.item_id`).all<{item_no:string}>();
const detailByAge = (db:D1Database,limit:number) => db.prepare(`
  SELECT i.item_no FROM item_erp_detail_checks c INDEXED BY idx_item_erp_detail_rotation
  JOIN items i ON i.id=c.item_id LEFT JOIN item_erp_batches b ON b.item_id=i.id WHERE ${ROTATABLE} AND NOT ${BATCH_CHANGED}
  ORDER BY c.attempted_at,c.item_id LIMIT ?`).bind(limit).all<{item_no:string}>();

function queue(db: D1Database, run: string, type: "ITEM_SYNC"|"ITEM_NO", now: string, owner: number|null, target: Range|string, notBefore: string|null=null) {
  const expires = new Date(Date.parse(notBefore??now)+60*60000).toISOString();
  const code = typeof target === "string" ? target : target.codeFrom;
  return db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,include_cost,item_sync_run_id,not_before)
    SELECT ?1,?2,?3,?4,?5,'QUEUED',?6,?7,1,id,?9 FROM item_erp_sync_runs WHERE id=?8 AND status='running'`)
    .bind(crypto.randomUUID(),owner,code,type,typeof target==="string"?null:JSON.stringify(target),now,expires,run,notBefore);
}

export async function startItemSync(db:D1Database, now:string, trigger:"manual"|"scheduled", owner:number|null, day:string|null=null,
  detailLimit:number|null=null): Promise<string|null> {
  const id = crypto.randomUUID(), kind = detailLimit===null ? "ITEM_SYNC" : "ITEM_DETAIL_SYNC";
  if (day && await db.prepare("SELECT 1 FROM item_erp_sync_runs WHERE kind=? AND scheduled_day=?").bind(kind,day).first()) return null;
  if (await db.prepare("SELECT 1 FROM item_erp_sync_runs WHERE kind=? AND status='running'").bind(kind).first()) return null;
  const targets = detailLimit===null ? null
    : [...(await batchManagedByAge(db)).results,...(await detailByAge(db,detailLimit)).results].map(row=>row.item_no);
  if (targets && !targets.length) return null;
  const result = await db.batch([
    db.prepare(`INSERT INTO item_erp_sync_runs(id,kind,trigger_type,scheduled_day,started_at,status,work_json)
      VALUES(?,?,?,?,?,'running',?) ON CONFLICT DO NOTHING`).bind(id,kind,trigger,day,now,targets?JSON.stringify(targets):null),
    queue(db,id,targets?"ITEM_NO":"ITEM_SYNC",now,owner,targets?.[0]??RANGE),
  ]);
  return result[0].meta.changes===1 ? id : null;
}

/** 已標成 ERP 已刪除、或還在待確認清單的商品。 */
const NOT_FOUND_IDS = `SELECT id FROM items WHERE erp_missing_since IS NOT NULL
  UNION SELECT record_id FROM erp_missing_reviews WHERE entity='ITEM'`;
export const itemsNotFoundCount = async (db:D1Database) => (await db.prepare(`SELECT COUNT(*) n FROM (${NOT_FOUND_IDS})`).first<{n:number}>())?.n ?? 0;

/**
 * 只重查查不到的商品（使用者 2026-12-29）：手動按一次全部問完，每批 50 筆依序送，不重跑全部品號。
 * 當成一次沒有範圍頁的全量同步，直接用品號確認。查得到的自動恢復，還是查不到的維持原狀，可以再按。
 * work_json 有值就是這種重查。
 */
export async function startItemRecheck(db:D1Database, now:string): Promise<"started"|"active"|"none"> {
  if (await db.prepare("SELECT 1 FROM item_erp_sync_runs WHERE kind='ITEM_SYNC' AND status='running'").first()) return "active";
  if (!await itemsNotFoundCount(db)) return "none";
  const id = crypto.randomUUID();
  const result = await db.batch([
    db.prepare(`INSERT INTO item_erp_sync_runs(id,kind,trigger_type,started_at,status,work_json)
      VALUES(?,'ITEM_SYNC','manual',?,'running','{"recheck":true}') ON CONFLICT DO NOTHING`).bind(id,now),
    db.prepare(`INSERT INTO item_erp_sync_pages(run_id,lower_code,upper_code,codes_json)
      SELECT r.id,?2,?3,(SELECT json_group_array(id) FROM (${NOT_FOUND_IDS})) FROM item_erp_sync_runs r WHERE r.id=?1`)
      .bind(id,ITEM_SYNC_FIRST_CODE,ITEM_SYNC_LAST_CODE),
    ...verifyOrFinish(db,id,now,now,ITEM_RECHECK_LIMIT),
  ]);
  return result[0].meta.changes===1 ? "started" : "active";
}

export async function itemSyncSettings(db:D1Database) {
  const settings = await db.prepare("SELECT detail_limit,detail_time FROM item_erp_sync_settings WHERE id=1")
    .first<{detail_limit:number;detail_time:string}>();
  return {detailLimit:settings?.detail_limit??ITEM_DETAIL_DEFAULT_LIMIT,detailTime:settings?.detail_time??ITEM_DETAIL_DEFAULT_TIME};
}

export async function scheduleItemSync(db:D1Database,time:number) {
  const now = new Date(time).toISOString(), taipei = new Date(time+8*3600000).toISOString();
  const orphaned = await db.prepare(`SELECT id FROM item_erp_sync_runs WHERE status='running'
    AND NOT EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=item_erp_sync_runs.id
      AND q.status IN ('QUEUED','RUNNING'))`).all<{id:string}>();
  if (orphaned.results.length) {
    const ids = JSON.stringify(orphaned.results.map(row=>row.id));
    await db.batch([
      db.prepare(`UPDATE item_erp_sync_runs SET status='failed',completed_at=?1,error_message='ERP 同步工作已中斷',work_json=NULL
        WHERE id IN (SELECT value FROM json_each(?2)) AND status='running'
          AND NOT EXISTS(SELECT 1 FROM erp_item_queries q WHERE q.item_sync_run_id=item_erp_sync_runs.id AND q.status IN ('QUEUED','RUNNING'))`).bind(now,ids),
      db.prepare(`DELETE FROM item_erp_sync_pages WHERE run_id IN
        (SELECT id FROM item_erp_sync_runs WHERE id IN (SELECT value FROM json_each(?1)) AND status='failed')`).bind(ids),
    ]);
  }
  const minute = (value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
  const localMinute = minute(taipei.slice(11,16)), day = taipei.slice(0,10);
  if (localMinute>=150 && localMinute<180) await startItemSync(db,now,"scheduled",null,day);
  const settings = await itemSyncSettings(db), distance = localMinute-minute(settings.detailTime);
  if (distance>=0 && distance<30) await startItemSync(db,now,"scheduled",null,day,settings.detailLimit);
}

export function readSyncPage(body:Record<string,unknown>, expected:ItemSyncTarget) {
  const target = parseItemSyncTarget(body);
  if (JSON.stringify(target)!==JSON.stringify(expected) || !Array.isArray(body.items) || body.items.length>ITEM_SYNC_PAGE_LIMIT
      || !Array.isArray(body.fields) || body.fields.length || !Array.isArray(body.warehouses) || body.warehouses.length
      || body.total!==body.items.length || typeof body.truncated!=="boolean") throw new ErpSyncInputError("ERP 同步批次格式不正確");
  const profiles = body.items.map(row=>{
    if (!row || typeof row!=="object" || !Array.isArray(row.fields) || row.fields.length>52
      || row.fields.some((field:ErpField)=>!field || typeof field.name!=="string"))
      throw new ErpSyncInputError("ERP 同步品號欄位不正確");
    return parseErpItemProfile(row.fields);
  });
  const codes = profiles.map(codeOf);
  if (new Set(codes).size!==codes.length || codes.some((code,i)=>i>0&&codes[i-1].toUpperCase()>code.toUpperCase()))
    throw new ErpSyncInputError("ERP 同步品號排序或唯一性不正確");
  if ("codes" in expected) {
    if (body.truncated || codes.some(code=>!expected.codes.includes(code))) throw new ErpSyncInputError("ERP 同步回傳未要求的品號");
  } else if (codes.some(code=>code.toUpperCase()<expected.codeFrom.toUpperCase()||code.toUpperCase()>expected.codeTo.toUpperCase())) {
    throw new ErpSyncInputError("ERP 同步回傳的品號超出範圍");
  }
  if (body.outcome==="FOUND" ? !codes.length : codes.length || body.truncated)
    throw new ErpSyncInputError("ERP 同步狀態不正確");
  return {profiles,codes,truncated:body.truncated};
}

export async function completeItemSyncRun(db:D1Database, id:string, type:"ITEM_SYNC"|"ITEM_NO", code:string,
  targetJson:string|null, status:string, error:string|null, body:Record<string,unknown>, now:string,
  fields:ErpField[], warehouses:ErpField[][], errorCode:string|null=null, batches?:ErpBatchReport): Promise<D1PreparedStatement[]> {
  const run = await db.prepare("SELECT * FROM item_erp_sync_runs WHERE id=? AND status='running'").bind(id).first<Run>();
  if (!run) throw new ErpSyncInputError("ERP 同步已結束");
  if (type==="ITEM_NO") {
    const warehouseUpdates = status==="DONE" ? warehouseStatements(db,code,warehouses,now) : [
      db.prepare(`INSERT INTO item_erp_detail_checks(item_id,attempted_at) SELECT id,?2 FROM items WHERE item_no=?1
        ON CONFLICT(item_id) DO UPDATE SET attempted_at=?2`).bind(code,now),
    ];
    const hasWarehouseWrite = status==="DONE" && warehouses.length>0;
    const updates = hasWarehouseWrite ? [warehouseUpdates[0]] : [];
    const targets = JSON.parse(run.work_json??"[]") as string[];
    // ERP screen stuck (2026-12-10, user): the same 品號 is tried three times in all, ten minutes apart;
    // a third ERP_STATE stops the rotation with an error.
    let stuck = false;
    if (status==="FAILED" && errorCode==="ERP_STATE") {
      const recent = await db.prepare(`SELECT error_code FROM erp_item_queries WHERE item_sync_run_id=?1 AND query_type='ITEM_NO'
        AND status IN ('DONE','NOT_FOUND','FAILED') ORDER BY completed_at DESC LIMIT 3`).bind(id).all<{error_code:string|null}>();
      let streak = 1;
      for (const row of recent.results) { if (row.error_code!=="ERP_STATE") break; streak++; }
      if (streak < ITEM_DETAIL_STUCK_ATTEMPTS)
        return [queue(db,id,"ITEM_NO",now,null,code,new Date(Date.parse(now)+ITEM_DETAIL_RETRY_WAIT_MS).toISOString())];
      stuck = true;
    }
    if (stuck) error = "ERP 畫面狀態不符，同一品號試了 3 次（間隔 10 分鐘）仍失敗，已停止本次輪替";
    const next = stuck ? undefined : targets[run.read_count+run.failed_count+1];
    updates.push(db.prepare(`UPDATE item_erp_sync_runs SET read_count=read_count+?2,failed_count=failed_count+?3,
      updated_count=updated_count+CASE WHEN ?7 AND changes()>0 THEN 1 ELSE 0 END,
      status=CASE WHEN ?4 THEN status WHEN failed_count+?3>0 THEN 'failed' ELSE 'succeeded' END,
      completed_at=CASE WHEN ?4 THEN NULL ELSE ?5 END,
      error_message=COALESCE(?6,error_message),work_json=CASE WHEN ?4 THEN work_json ELSE NULL END WHERE id=?1`)
      .bind(id,status==="DONE"?1:0,status==="DONE"?0:1,next?1:0,now,status==="DONE"?null:error??"ERP 查無品號",hasWarehouseWrite?1:0));
    updates.push(...warehouseUpdates.slice(hasWarehouseWrite?1:0));
    if (status==="DONE") updates.push(...batchStatements(db,code,batches,now));
    if (next) updates.push(queue(db,id,"ITEM_NO",now,null,next));
    return updates;
  }
  const target = parseItemSyncTarget(JSON.parse(targetJson??"{}"));
  if (status==="FAILED") return [db.prepare(`UPDATE item_erp_sync_runs SET status='failed',completed_at=?2,error_message=?3 WHERE id=?1`).bind(id,now,error),
    db.prepare("DELETE FROM item_erp_sync_pages WHERE run_id=?").bind(id)];
  const page = readSyncPage(body,target);
  const untrusted = untrustedRead(targetJson,page.codes);
  if (untrusted && !run.work_json) {
    const again = await retryRead(db,id,targetJson,now);
    return again ? [again] : completeItemSyncRun(db,id,type,code,targetJson,"FAILED",SYNC_UNREADABLE,body,now,fields,warehouses);
  }
  if ("codes" in target) {
    // Candidates the range pages did not return are asked for once more by 品號 (V0.33.2).
    // ERP's collation can order 品號 with symbols differently from ours, so a page seam may skip one.
    const changes = await itemMasterStatements(db,page.profiles,now);
    const returned = new Set(page.codes.map(code=>code.toUpperCase()));
    const absent = target.codes.filter(code=>!returned.has(code.toUpperCase()));
    return [...changes.statements,
      db.prepare(`UPDATE item_erp_sync_runs SET read_count=read_count+?2,added_count=added_count+?3,
        updated_count=updated_count+?4,restored_count=restored_count+?5 WHERE id=?1`)
        .bind(id,changes.read,changes.added,changes.updated,changes.restored),
      // 重查遇到 ERP 沒回覆的一批：跳過，繼續問下一批，由使用者再按一次。
      ...(untrusted ? [db.prepare("UPDATE item_erp_sync_runs SET failed_count=failed_count+?2,error_message=?3 WHERE id=?1")
        .bind(id,absent.length-1,RECHECK_UNREADABLE)] : []),
      // 不自動標已刪除，列為待確認，由超級管理員決定（使用者 2026-12-29）。已在清單上的不重複計。
      db.prepare(`INSERT INTO erp_missing_reviews(entity,record_id,missing_since) SELECT DISTINCT 'ITEM',id,?3 FROM (${CANDIDATES})
        WHERE erp_missing_since IS NULL AND item_no IN (SELECT value FROM json_each(?4)) ON CONFLICT DO NOTHING`)
        .bind(id,run.started_at,now,JSON.stringify(absent)),
      db.prepare("UPDATE item_erp_sync_runs SET retired_count=retired_count+changes() WHERE id=?1").bind(id),
      db.prepare(`UPDATE item_erp_sync_pages SET codes_json=(SELECT json_group_array(c.value) FROM json_each(item_erp_sync_pages.codes_json) c
        WHERE c.value NOT IN (SELECT id FROM items WHERE item_no IN (SELECT value FROM json_each(?2)))) WHERE run_id=?1`)
        .bind(id,JSON.stringify(target.codes)),
      ...verifyOrFinish(db,id,run.started_at,now,run.work_json ? ITEM_RECHECK_LIMIT : ITEM_SYNC_COMPARE_LIMIT-1)];
  }
  const last = page.codes.at(-1);
  if (page.truncated && (!last || last.toUpperCase()<=target.codeFrom.toUpperCase() || last.toUpperCase()>=target.codeTo.toUpperCase()
    || page.codes.at(-2)?.toUpperCase()===last.toUpperCase())) throw new ErpSyncInputError("ERP 同步接續品號無法前進");
  const first = target.codeFrom===ITEM_SYNC_FIRST_CODE;
  const profiles = page.profiles.filter(profile=>first || codeOf(profile)!==target.codeFrom);
  const changes = await itemMasterStatements(db,profiles,now);
  const upper = page.truncated ? last! : target.codeTo;
  const existing = await db.prepare(`SELECT id,item_no FROM items WHERE is_active=1 AND item_no COLLATE NOCASE>=?1
    AND item_no COLLATE NOCASE<=?2 AND created_at<=?3`).bind(target.codeFrom,upper,run.started_at).all<{id:number;item_no:string}>();
  const seen = new Set(page.codes);
  // The previous page owns the seam; a later export omitting its inclusive cursor cannot retire it.
  const missing = existing.results.filter(item=>!seen.has(item.item_no) && (first || item.item_no.toUpperCase()!==target.codeFrom.toUpperCase()));
  const result = [...changes.statements,
    db.prepare("INSERT INTO item_erp_sync_pages(run_id,lower_code,upper_code,codes_json) VALUES(?,?,?,?)")
      .bind(id,target.codeFrom,upper,JSON.stringify(missing.map(item=>item.id))),
    db.prepare(`UPDATE item_erp_sync_runs SET read_count=read_count+?2,added_count=added_count+?3,
      updated_count=updated_count+?4,restored_count=restored_count+?5 WHERE id=?1`)
      .bind(id,changes.read,changes.added,changes.updated,changes.restored),
  ];
  if (page.truncated) return [...result,queue(db,id,"ITEM_SYNC",now,null,{codeFrom:last!,codeTo:target.codeTo})];
  return [...result,...verifyOrFinish(db,id,run.started_at,now)];
}

/** Active items a range page did not return (?1 run, ?2 run start): still to be asked for by 品號. */
const CANDIDATES = `SELECT i.id,i.item_no,i.erp_missing_since FROM item_erp_sync_pages p CROSS JOIN json_each(p.codes_json) candidates
  JOIN items i ON i.id=candidates.value WHERE p.run_id=?1 AND (i.is_active=1 OR i.erp_missing_since IS NOT NULL)
    AND (i.erp_synced_at IS NULL OR i.erp_synced_at<=?2) AND NOT EXISTS(
      SELECT 1 FROM item_erp_detail_checks c WHERE c.item_id=i.id AND c.checked_at>?2)`;

/**
 * A range sweep alone proves nothing: up to 99 remaining candidates are queued as one ITEM_SYNC by 品號, and
 * only those ERP then does not return wait for the Super Admin (erp_missing_reviews). With none left the run ends.
 * One 品號 the sweep did return goes along as `control`: an answer without it proves nothing (erp-sync-retry.ts).
 */
function verifyOrFinish(db:D1Database, id:string, startedAt:string, now:string, limit=ITEM_SYNC_COMPARE_LIMIT-1) {
  const job = crypto.randomUUID(), expires = new Date(Date.parse(now)+60*60000).toISOString();
  return [
    db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,keyword,status,created_at,expires_at,include_cost,item_sync_run_id)
      SELECT ?3,NULL,json_extract(codes,'$[0]'),'ITEM_SYNC',CASE WHEN control IS NULL THEN json_object('codes',json(codes))
        ELSE json_object('codes',json_insert(codes,'$[#]',control),'control',control) END,'QUEUED',?4,?5,1,?1
      FROM (SELECT json_group_array(item_no) codes,count(*) n FROM (SELECT DISTINCT item_no FROM (${CANDIDATES})
        ORDER BY upper(item_no) LIMIT ${limit})),
        (SELECT (SELECT item_no FROM items WHERE is_active=1 AND erp_missing_since IS NULL AND erp_profile_json IS NOT NULL
          AND id NOT IN (SELECT value FROM item_erp_sync_pages p CROSS JOIN json_each(p.codes_json) WHERE p.run_id=?1) ORDER BY id LIMIT 1) control)
      WHERE n>0 AND EXISTS(SELECT 1 FROM item_erp_sync_runs WHERE id=?1 AND status='running')`).bind(id,startedAt,job,now,expires),
    db.prepare(`UPDATE item_erp_sync_runs SET status='succeeded',completed_at=?2 WHERE id=?1 AND status='running'
      AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?3)`).bind(id,now,job),
    db.prepare("DELETE FROM item_erp_sync_pages WHERE run_id=?1 AND NOT EXISTS(SELECT 1 FROM erp_item_queries WHERE id=?2)").bind(id,job),
  ];
}

export async function singleItemSyncStatements(db:D1Database, code:string, fields:ErpField[], warehouses:ErpField[][], now:string,
  batches?:ErpBatchReport) {
  const updates = await itemMasterStatements(db,[parseErpItemProfile(fields)],now);
  return [...updates.statements,...warehouseStatements(db,code,warehouses,now,true),...batchStatements(db,code,batches,now),
    db.prepare(`INSERT INTO item_erp_sync_runs(id,kind,trigger_type,started_at,completed_at,status,read_count,added_count,updated_count,restored_count)
      VALUES(?1,'ITEM_NO','single',?2,?2,'succeeded',1,?3,?4,?5)`)
      .bind(crypto.randomUUID(),now,updates.added,updates.updated,updates.restored)];
}
