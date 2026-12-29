import { ITEM_ERP_DELETED, ITEM_NAME_TAG_NONE, type ItemNameTagMap } from "./item-name-tag";
import type { ItemSummary } from "./item";
import { asciiLower, compareText } from "./list-snapshot";

/** 商品清單的一列；不含成本與任何價格。 */
export interface ItemListRow {
  id: number;
  itemNo: string;
  name: string;
  categoryCode: string | null;
  categoryName: string | null;
  isActive: boolean;
  deleted: boolean;
  /** 已轉小寫、可搜尋的內容：現行品號、品名、規格、分類、條碼。預定品號與舊品號暫時隱藏，不可搜尋（使用者 2026-12-29）。 */ search: readonly string[];
}

/** 順序與 worker/lists/list-snapshot.ts 的 items 欄位一致。 */
export function itemListRow(raw: unknown): ItemListRow {
  const [id, itemNo, name, spec, categoryCode, erpCategory, barcode, , active, deleted, , siteCategory] = raw as
    [number, string, string, string | null, string | null, string | null, string | null, string | null, number, number, string[], string | null];
  return { id, itemNo, name, categoryCode, categoryName: erpCategory ?? siteCategory, isActive: active === 1, deleted: deleted === 1,
    search: [itemNo, name, spec, erpCategory, barcode, siteCategory].filter((value): value is string => Boolean(value)).map(asciiLower) };
}

export function itemRowFromSummary(row: ItemSummary): ItemListRow {
  return { id: row.id, itemNo: row.itemNo, name: row.name, categoryCode: null, categoryName: row.erpCategoryName ?? row.category?.name ?? null,
    isActive: row.isActive, deleted: !row.isActive, search: [] };
}

export const compareItems = (a: ItemListRow, b: ItemListRow) => compareText(a.itemNo, b.itemNo);

/** 品名開頭 < 與第一個 > 之間的文字，與伺服器查詢相同；沒有 > 時為空字串。 */
const tagOf = (name: string): string | null => name.startsWith("<") ? name.slice(1, Math.max(1, name.indexOf(">"))) : null;

export interface ItemListCriteria { q: string; erpCategories: readonly string[]; nameTags: readonly string[]; tags: ItemNameTagMap }

/** 與 `ItemRepository.search` 相同的條件；scripts/list-snapshot.test.mjs 逐一比對兩邊的結果。 */
export function filterItems(rows: readonly ItemListRow[], { q, erpCategories, nameTags, tags }: ItemListCriteria): ItemListRow[] {
  const keyword = asciiLower(q.trim()), categories = new Set(erpCategories);
  const deleted = nameTags.includes(ITEM_ERP_DELETED), picked = nameTags.filter(value => value !== ITEM_ERP_DELETED);
  const plain = picked.includes(ITEM_NAME_TAG_NONE), wanted = new Set(picked.filter(value => value !== ITEM_NAME_TAG_NONE));
  return rows.filter(row => {
    if (picked.length) {
      const tag = tagOf(row.name);
      const live = !row.deleted && ((tag !== null && wanted.has(tag)) || (plain && (tag === null || !Object.hasOwn(tags, tag))));
      if (!live && !(deleted && row.deleted)) return false;
    } else if (row.deleted !== deleted) return false;
    if (categories.size && (row.categoryCode === null || !categories.has(row.categoryCode))) return false;
    return !keyword || row.search.some(text => text.includes(keyword));
  });
}

/** 打品名找品號：品號、品名都可以搜尋，用空白隔開的每個字都要有；不含已刪除的。最多 `limit` 筆，開頭相同的在前。 */
export function suggestItems(rows: readonly ItemListRow[], text: string, limit = 30): { itemNo: string; name: string }[] {
  const words = asciiLower(text.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found = rows.filter(row => {
    if (row.deleted) return false;
    const target = asciiLower(row.itemNo + " " + row.name);
    return words.every(word => target.includes(word));
  });
  const rank = (row: ItemListRow) => asciiLower(row.name).replace(/^<[^>]*>/, "").startsWith(words[0]) || asciiLower(row.itemNo).startsWith(words[0]) ? 0 : 1;
  return found.sort((a, b) => rank(a) - rank(b)).slice(0, limit).map(row => ({ itemNo: row.itemNo, name: row.name }));
}

/** 篩選選單用：目前清單上真的有的分類（依代號）與已確認標籤。 */
export function itemListOptions(rows: readonly ItemListRow[], tags: ItemNameTagMap) {
  const categories = new Map<string, string | null>(), used = new Set<string>();
  for (const row of rows) {
    if (row.deleted) continue;
    if (row.categoryCode && (categories.get(row.categoryCode) ?? "") <= (row.categoryName ?? "")) categories.set(row.categoryCode, row.categoryName);
    const tag = tagOf(row.name);
    if (tag !== null && Object.hasOwn(tags, tag)) used.add(tag);
  }
  return { erpCategories: [...categories].sort(([a], [b]) => compareText(a, b)).map(([code, name]) => ({ code, name })), nameTagsInUse: [...used] };
}
