import type { ListSnapshotKind } from "../../shared/list-snapshot";
import { failure } from "../http/response";

/** 每段最多這麼多編號：一段的文字小，Worker 只轉交，不會用掉免費方案的運算時間。 */
export const SNAPSHOT_PART_SIZE = 1500;
/** 打開頁面要補讀的列超過這個數就重做完整清單。 */
export const SNAPSHOT_REBUILD_CHANGES = 200;
/** 伺服器搜尋每次都要補讀變動，超過這個數就先重做，之後每次只讀幾列。 */
const SEARCH_REBUILD_CHANGES = 50;
/** 剛做好的清單先不重做：ERP 大量同步時，往前多抓的時間內都是變動。 */
const REBUILD_GAP_MS = 10*60000;
/** 寫入的時間在送進資料庫之前就決定了，補讀時往前多抓這段時間才不會漏。 */
const OVERLAP_MS = 5*60000;

/** 欄位順序與 shared/item-list.ts、shared/customer-list.ts 一致。成本、價格、電話、地址不可加進來。 */
const SOURCES: Record<ListSnapshotKind, { table: string; from: string; row: string; where: string; changedAt: string }> = {
  items: {
    table: "items", changedAt: "t.erp_synced_at",
    // Z 開頭是 ERP 的費用／折讓代碼，商品清單不顯示。
    where: "t.item_no NOT LIKE 'Z%'",
    from: "items t LEFT JOIN item_categories c ON c.id=t.item_category_id",
    row: `json_array(t.id,t.item_no,t.name,t.spec,t.erp_category_code,t.erp_category_name,t.erp_barcode,t.planned_item_no,t.is_active,t.erp_missing_since IS NOT NULL,
      json((SELECT json_group_array(h.item_no) FROM item_number_history h WHERE h.item_id=t.id AND h.is_searchable=1)),c.name)`,
  },
  customers: {
    table: "customers", changedAt: "t.updated_at", where: "1=1", from: "customers t",
    row: `json_array(t.id,t.customer_no,t.short_name,t.full_name,t.tax_id,t.customer_category_id,t.region_id,t.owner_employee_id,t.customer_status_id,
      coalesce(json_extract(t.erp_profile_json,'$.fields.業務人員'),'')<>'',t.erp_missing_since IS NOT NULL)`,
  },
};

interface Head { version: string; parts: number }

async function readHead(db: D1Database, kind: ListSnapshotKind): Promise<Head | null> {
  const row = await db.prepare("SELECT MIN(built_at) AS version,COUNT(*) AS parts FROM list_snapshots WHERE kind=?").bind(kind).first<{ version: string | null; parts: number }>();
  return row?.version ? { version: row.version, parts: row.parts } : null;
}

/** 內容由 D1 直接組好；整批一起換，不會出現新舊混在一起的清單。 */
async function rebuild(db: D1Database, kind: ListSnapshotKind, now: string): Promise<Head> {
  const source = SOURCES[kind];
  const max = (await db.prepare(`SELECT COALESCE(MAX(id),0) AS id FROM ${source.table}`).first<{ id: number }>())?.id ?? 0;
  const parts = Math.floor(max/SNAPSHOT_PART_SIZE)+1;
  await db.batch([
    db.prepare("DELETE FROM list_snapshots WHERE kind=?").bind(kind),
    ...Array.from({ length: parts }, (_, part) => db.prepare(`INSERT INTO list_snapshots(kind,part,built_at,row_count,body)
      SELECT ?1,?2,?3,COUNT(*),json_group_array(json(v)) FROM (SELECT ${source.row} AS v FROM ${source.from} WHERE t.id BETWEEN ?4 AND ?5 AND ${source.where})`)
      .bind(kind, part, now, part*SNAPSHOT_PART_SIZE, (part+1)*SNAPSHOT_PART_SIZE-1)),
  ]);
  return { version: now, parts };
}

async function changesSince(db: D1Database, kind: ListSnapshotKind, since: string): Promise<{ n: number; body: string }> {
  const source = SOURCES[kind], from = new Date(Date.parse(since)-OVERLAP_MS).toISOString();
  const row = await db.prepare(`SELECT COUNT(*) AS n,json_group_array(json(v)) AS body FROM (SELECT ${source.row} AS v FROM ${source.from}
    WHERE ${source.changedAt}>=? AND ${source.where})`).bind(from).first<{ n: number; body: string }>();
  return row ?? { n: 0, body: "[]" };
}

/** 伺服器自己搜尋用：完整清單加上變動，只讀幾列，不掃整張表。回傳的欄位順序同 SOURCES。 */
export async function readSnapshotRows(db: D1Database, kind: ListSnapshotKind, now: string): Promise<unknown[][]> {
  const read = async () => (await db.prepare("SELECT built_at,body FROM list_snapshots WHERE kind=? ORDER BY part").bind(kind).all<{ built_at: string; body: string }>()).results;
  let parts = await read();
  let changes = parts.length ? await changesSince(db, kind, parts[0].built_at) : null;
  if (!changes || changes.n > SEARCH_REBUILD_CHANGES && Date.parse(now)-Date.parse(parts[0].built_at) > REBUILD_GAP_MS) {
    await rebuild(db, kind, now);
    [parts, changes] = [await read(), await changesSince(db, kind, now)];
  }
  const rows = new Map<unknown, unknown[]>();
  for (const body of [...parts.map(part => part.body), changes.body]) for (const row of JSON.parse(body) as unknown[][]) rows.set(row[0], row);
  return [...rows.values()];
}

const raw = (data: string, requestId: string) => new Response(`{"ok":true,"data":${data},"requestId":${JSON.stringify(requestId)}}`,
  { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** `/list`：版本、段數與變動；`/list/parts/:n?version=`：一段內容。呼叫前必須已通過該模組的權限檢查。 */
export async function handleListSnapshot(db: D1Database, kind: ListSnapshotKind, path: string, url: URL, requestId: string, now: string): Promise<Response | null> {
  const part = /^\/parts\/(\d{1,4})$/.exec(path);
  if (part) {
    const row = await db.prepare("SELECT body FROM list_snapshots WHERE kind=? AND part=? AND built_at=?")
      .bind(kind, Number(part[1]), url.searchParams.get("version") ?? "").first<{ body: string }>();
    return row ? raw(row.body, requestId) : failure({ code: "LIST_VERSION_CHANGED", message: "清單剛更新，請重新載入" }, requestId, 409);
  }
  if (path !== "") return null;
  const since = url.searchParams.get("since");
  if (since !== null && !(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(since) && Number.isFinite(Date.parse(since))))
    return failure({ code: "VALIDATION_FAILED", message: "時間格式不正確" }, requestId, 422);
  if (since !== null) {
    const changes = await changesSince(db, kind, since);
    return raw(`{"version":"","parts":0,"at":${JSON.stringify(now)},"changes":${changes.body}}`, requestId);
  }
  let head = await readHead(db, kind);
  let changes = head ? await changesSince(db, kind, head.version) : null;
  if (!head || !changes || (changes.n > SNAPSHOT_REBUILD_CHANGES && Date.parse(now)-Date.parse(head.version) > REBUILD_GAP_MS)) {
    head = await rebuild(db, kind, now);
    changes = await changesSince(db, kind, now);
  }
  return raw(`{"version":${JSON.stringify(head.version)},"parts":${head.parts},"at":${JSON.stringify(now)},"changes":${changes.body}}`, requestId);
}
