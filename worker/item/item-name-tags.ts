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

/** 有「商品」且有「品名標籤通知」的啟用會員（超級管理員在矩陣上隱含全部權限，但角色不存在 D1，所以只有明確授權者在這裡）。 */
const RECIPIENTS = `SELECT m.id FROM app_members m WHERE m.is_active=1
  AND EXISTS(SELECT 1 FROM app_member_module_access a WHERE a.member_id=m.id AND a.module_code='ITEMS' AND a.enabled=1)
  AND EXISTS(SELECT 1 FROM app_member_module_access a WHERE a.member_id=m.id AND a.module_code='ITEMS_NAME_TAG_NOTICE' AND a.enabled=1)`;

/**
 * ERP 同步寫入品名後的標籤偵測：用已在記憶體的品名挑出開頭 <標籤>，只查一次已知標籤。
 * 新標籤 INSERT OR IGNORE 成待確認（附規則建議），並對每個新標籤發一則鈴鐺通知給有「品名標籤通知」的人；
 * 已存在（待確認或已確認）的標籤不會再通知。語句接在商品寫入之後同一批執行，所以筆數是寫入後的實際數量。
 */
export async function nameTagDetectionStatements(db: D1Database, names: Iterable<string | null | undefined>, now: string): Promise<D1PreparedStatement[]> {
  const found = collectLeadingNameTags(names);
  if (!found.size) return [];
  const known = await db.prepare("SELECT tag FROM item_name_tags WHERE tag IN (SELECT value FROM json_each(?))").bind(JSON.stringify([...found])).all<{ tag: string }>();
  const knownTags = new Set((known.results ?? []).map(row => row.tag));
  const statements: D1PreparedStatement[] = [];
  for (const tag of found) {
    if (knownTags.has(tag)) continue;
    const suggested = suggestItemNameTagKind(tag), noticeId = crypto.randomUUID();
    // 鈴鐺只顯示標題，所以標題帶標籤與建議；內文再加筆數與下一步。
    const title = `發現新的品名標籤 <${tag}>${suggested ? `（建議：${ITEM_NAME_TAG_KIND_LABELS[suggested]}）` : ""}`;
    const body = title + "，共 ";
    statements.push(
      db.prepare(`INSERT OR IGNORE INTO item_name_tags(tag,kind,status,suggested_kind,first_seen_at,updated_at)
        VALUES(?1,?2,'pending',?3,?4,?4)`).bind(tag, suggested ?? "notTag", suggested, now),
      db.prepare(`INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,status_to,after_json)
        SELECT 'item_name_tag',?1,'item_name_tag.detected',NULL,?2,'pending',?3
        WHERE EXISTS(SELECT 1 FROM item_name_tags WHERE tag=?1 AND status='pending' AND first_seen_at=?2)`)
        .bind(tag, now, JSON.stringify({ 建議分類: suggested ? ITEM_NAME_TAG_KIND_LABELS[suggested] : "無" })),
      db.prepare(`INSERT INTO hub_notices(id,kind,title,body,created_by,author_name,created_at)
        SELECT ?1,'personal',?7,?2||(SELECT COUNT(*) FROM items WHERE substr(name,1,?4)=?3)||' 筆，請到商品設定確認',NULL,'系統',?5
        WHERE EXISTS(SELECT 1 FROM item_name_tags WHERE tag=?6 AND status='pending' AND first_seen_at=?5) AND EXISTS(${RECIPIENTS})`)
        .bind(noticeId, body, `<${tag}>`, [...`<${tag}>`].length, now, tag, title),
      db.prepare(`INSERT INTO hub_notice_recipients(notice_id,member_id) SELECT ?1,id FROM (${RECIPIENTS})
        WHERE EXISTS(SELECT 1 FROM hub_notices WHERE id=?1)`).bind(noticeId),
    );
  }
  return statements;
}
