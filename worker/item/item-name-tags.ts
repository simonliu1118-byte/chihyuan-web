import {
  ITEM_NAME_TAG_KIND_LABELS, collectLeadingNameTags, isItemNameTagKind, isItemNameTagStoredKind, suggestItemNameTagKind,
  type ItemNameTagKind, type ItemNameTagMap, type ItemNameTagStatus, type ItemNameTagStoredKind,
} from "../../shared/item-name-tag";

export type ItemNameTagRow = {
  tag: string; kind: ItemNameTagStoredKind; status: ItemNameTagStatus; suggestedKind: ItemNameTagKind | null;
  firstSeenAt: string; confirmedAt: string | null; confirmedBy: number | null; updatedAt: string; itemCount: number;
};
type Stored = {
  tag: string; kind: ItemNameTagStoredKind; status: ItemNameTagStatus; suggested_kind: ItemNameTagKind | null;
  first_seen_at: string; confirmed_at: string | null; confirmed_by: number | null; updated_at: string;
};
export class ItemNameTagError extends Error {
  constructor(readonly code: string, message: string, readonly status = 422) { super(message); }
}

/** 已確認、要顯示成標籤的對照；隨商品查詢選項一次送出，畫面不逐列查詢。 */
export async function confirmedNameTagMap(db: D1Database): Promise<ItemNameTagMap> {
  const rows = await db.prepare("SELECT tag,kind FROM item_name_tags WHERE status='confirmed' AND kind<>'notTag'")
    .all<{ tag: string; kind: ItemNameTagKind }>();
  return Object.fromEntries((rows.results ?? []).filter(row => isItemNameTagKind(row.kind)).map(row => [row.tag, row.kind]));
}

/** 商品清單（不含 Z 開頭費用代碼）目前有商品在用的已確認標籤，給清單篩選。 */
export async function nameTagsInUse(db: D1Database): Promise<string[]> {
  const rows = await db.prepare(`SELECT tag FROM item_name_tags WHERE status='confirmed' AND kind<>'notTag' AND tag IN (
    SELECT substr(name,2,instr(name,'>')-2) FROM items WHERE substr(name,1,1)='<' AND item_no NOT LIKE 'Z%' AND erp_missing_since IS NULL)`).all<{ tag: string }>();
  return (rows.results ?? []).map(row => row.tag);
}

/** 單一 GROUP BY：品名以 <標籤> 開頭的商品筆數（標籤 1–20 字、不含巢狀 < >）。 */
async function itemCounts(db: D1Database): Promise<Map<string, number>> {
  const rows = await db.prepare(`SELECT t AS tag,COUNT(*) AS n FROM (
      SELECT substr(name,2,instr(name,'>')-2) AS t FROM items WHERE substr(name,1,1)='<' AND instr(name,'>') BETWEEN 3 AND 22)
    WHERE instr(t,'<')=0 GROUP BY t`).all<{ tag: string; n: number }>();
  return new Map((rows.results ?? []).map(row => [row.tag, row.n]));
}

export async function listNameTags(db: D1Database): Promise<ItemNameTagRow[]> {
  const [rows, counts] = await Promise.all([
    db.prepare(`SELECT tag,kind,status,suggested_kind,first_seen_at,confirmed_at,confirmed_by,updated_at FROM item_name_tags
      ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,first_seen_at DESC,tag`).all<Stored>(),
    itemCounts(db),
  ]);
  return (rows.results ?? []).map(row => ({
    tag: row.tag, kind: row.kind, status: row.status, suggestedKind: row.suggested_kind, firstSeenAt: row.first_seen_at,
    confirmedAt: row.confirmed_at, confirmedBy: row.confirmed_by, updatedAt: row.updated_at, itemCount: counts.get(row.tag) ?? 0,
  }));
}

/** 確認待確認標籤，或修改已確認標籤的分類；寫稽核（修改前後）。 */
export async function saveNameTag(db: D1Database, input: unknown, actorMemberId: number, now: string, requestId: string | null): Promise<ItemNameTagRow[]> {
  const body = (input && typeof input === "object" ? input : {}) as { tag?: unknown; kind?: unknown };
  if (typeof body.tag !== "string" || !body.tag) throw new ItemNameTagError("ITEM_NAME_TAG_INVALID", "請選擇標籤");
  if (!isItemNameTagStoredKind(body.kind)) throw new ItemNameTagError("ITEM_NAME_TAG_INVALID", "請選擇分類");
  const before = await db.prepare("SELECT tag,kind,status FROM item_name_tags WHERE tag=?").bind(body.tag).first<{ tag: string; kind: string; status: ItemNameTagStatus }>();
  if (!before) throw new ItemNameTagError("ITEM_NAME_TAG_NOT_FOUND", "找不到這個標籤", 404);
  if (before.status === "confirmed" && before.kind === body.kind) return listNameTags(db);
  await db.batch([
    db.prepare(`UPDATE item_name_tags SET kind=?2,status='confirmed',confirmed_at=CASE WHEN status='confirmed' THEN confirmed_at ELSE ?3 END,
      confirmed_by=CASE WHEN status='confirmed' THEN confirmed_by ELSE ?4 END,updated_at=?3 WHERE tag=?1`).bind(body.tag, body.kind, now, actorMemberId),
    db.prepare(`INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,request_id,status_from,status_to,before_json,after_json)
      VALUES('item_name_tag',?1,?2,?3,?4,?5,?6,'confirmed',?7,?8)`).bind(body.tag,
      before.status === "pending" ? "item_name_tag.confirmed" : "item_name_tag.kind_changed", actorMemberId, now, requestId, before.status,
      JSON.stringify({ 分類: before.status === "pending" ? "待確認" : ITEM_NAME_TAG_KIND_LABELS[before.kind as ItemNameTagStoredKind] }),
      JSON.stringify({ 分類: ITEM_NAME_TAG_KIND_LABELS[body.kind] })),
  ]);
  return listNameTags(db);
}

/**
 * ERP 同步寫入品名後的標籤偵測：用已在記憶體的品名挑出開頭 <標籤>，只查一次已知標籤。
 * 新標籤 INSERT OR IGNORE 成待確認（附規則建議）並寫一筆偵測 Audit；與商品寫入同一批，失敗一起回滾。
 * 不發推播通知：鈴鐺由首頁提醒即時計算待確認標籤（有「品名標籤通知」權限的人，含超級管理員）。
 */
export async function nameTagDetectionStatements(db: D1Database, names: Iterable<string | null | undefined>, now: string): Promise<D1PreparedStatement[]> {
  const found = collectLeadingNameTags(names);
  if (!found.size) return [];
  const known = await db.prepare("SELECT tag FROM item_name_tags WHERE tag IN (SELECT value FROM json_each(?))").bind(JSON.stringify([...found])).all<{ tag: string }>();
  const knownTags = new Set((known.results ?? []).map(row => row.tag));
  const statements: D1PreparedStatement[] = [];
  for (const tag of found) {
    if (knownTags.has(tag)) continue;
    const suggested = suggestItemNameTagKind(tag);
    statements.push(
      db.prepare(`INSERT OR IGNORE INTO item_name_tags(tag,kind,status,suggested_kind,first_seen_at,updated_at)
        VALUES(?1,?2,'pending',?3,?4,?4)`).bind(tag, suggested ?? "notTag", suggested, now),
      db.prepare(`INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,status_to,after_json)
        SELECT 'item_name_tag',?1,'item_name_tag.detected',NULL,?2,'pending',?3
        WHERE EXISTS(SELECT 1 FROM item_name_tags WHERE tag=?1 AND status='pending' AND first_seen_at=?2)`)
        .bind(tag, now, JSON.stringify({ 建議分類: suggested ? ITEM_NAME_TAG_KIND_LABELS[suggested] : "無" })),
    );
  }
  return statements;
}
