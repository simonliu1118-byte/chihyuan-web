import { ITEM_CATEGORY_GROUP_NAME_LIMIT, type ItemCategoryGroupRow } from "../../shared/item";
import { FieldValidationError } from "../validation/fields";

/** 商品大類名稱（ERP 分類代號第一碼 → 名稱），隨商品查詢選項送出，給清單「分類」篩選分組。 */
export async function categoryGroupNames(db: D1Database): Promise<Record<string, string>> {
  const rows = await db.prepare("SELECT prefix,name FROM item_category_groups").all<{ prefix: string; name: string }>();
  return Object.fromEntries((rows.results ?? []).map(row => [row.prefix, row.name]));
}

/** 商品設定 › 商品大類：ERP 目前用到的開頭加上已命名的，未命名的 name 為 null。 */
export async function listCategoryGroups(db: D1Database): Promise<ItemCategoryGroupRow[]> {
  const [used, names] = await Promise.all([
    db.prepare(`SELECT erp_category_code AS code,MAX(erp_category_name) AS name FROM items
      WHERE erp_category_code IS NOT NULL AND erp_category_code<>'' AND erp_missing_since IS NULL GROUP BY erp_category_code ORDER BY erp_category_code`)
      .all<{ code: string; name: string | null }>(),
    categoryGroupNames(db),
  ]);
  const byPrefix = new Map<string, string[]>(Object.keys(names).map(prefix => [prefix, []]));
  for (const row of used.results ?? []) {
    const prefix = row.code.slice(0, 1);
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), row.name || row.code]);
  }
  return [...byPrefix].sort(([a], [b]) => a < b ? -1 : 1).map(([prefix, categories]) => ({ prefix, name: names[prefix] ?? null, categories }));
}

export async function saveCategoryGroup(db: D1Database, input: unknown, actorMemberId: number, now: string, requestId: string | null): Promise<ItemCategoryGroupRow[]> {
  const body = (input && typeof input === "object" ? input : {}) as { prefix?: unknown; name?: unknown };
  const rows = await listCategoryGroups(db), before = rows.find(row => row.prefix === body.prefix);
  if (!before) throw new FieldValidationError({ prefix: "找不到這個商品大類" });
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > ITEM_CATEGORY_GROUP_NAME_LIMIT) throw new FieldValidationError({ name: `名稱請填 1～${ITEM_CATEGORY_GROUP_NAME_LIMIT} 個字` });
  if (rows.some(row => row.prefix !== before.prefix && row.name === name)) throw new FieldValidationError({ name: "這個名稱已經有了" });
  if (before.name === name) return rows;
  await db.batch([
    db.prepare(`INSERT INTO item_category_groups(prefix,name,updated_at,updated_by) VALUES(?1,?2,?3,?4)
      ON CONFLICT(prefix) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).bind(before.prefix, name, now, actorMemberId),
    db.prepare(`INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,request_id,before_json,after_json)
      VALUES('item_category_group',?1,'item_category_group.renamed',?2,?3,?4,?5,?6)`)
      .bind(before.prefix, actorMemberId, now, requestId, JSON.stringify({ 名稱: before.name ?? "未命名" }), JSON.stringify({ 名稱: name })),
  ]);
  return listCategoryGroups(db);
}
