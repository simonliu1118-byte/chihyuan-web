/** ERP 品名開頭的 <標籤>（例如「<停售>勤達 PVC無粉手套(M)」）只在畫面上拆成彩色標籤，資料不變。
 * 哪些標籤要顯示由資料表 item_name_tags 決定（已確認且分類不是「不是標籤」才顯示）；
 * 「<輔行訣五臟用藥法要>解讀」是書名，在表中標成「不是標籤」，照原樣顯示。 */
export type ItemNameTagKind = "ended" | "outOfStock" | "lastFew" | "changed" | "special";
export type ItemNameTagStoredKind = ItemNameTagKind | "notTag";
export type ItemNameTagStatus = "confirmed" | "pending";

export const ITEM_NAME_TAG_KINDS: readonly ItemNameTagKind[] = ["ended", "outOfStock", "lastFew", "changed", "special"];
export const ITEM_NAME_TAG_KIND_LABELS: Record<ItemNameTagStoredKind, string> = {
  ended: "已結束", outOfStock: "暫時沒貨", lastFew: "剩最後幾個", changed: "有變更", special: "特殊處理", notTag: "不是標籤",
};
/** 商品清單標籤篩選的「正常」：沒有顯示任何標籤。 */
export const ITEM_NAME_TAG_NONE = "";
/** 標籤篩選的「ERP 已刪除」：平常不列出，勾了才顯示。含 < >，不會和真的標籤文字相同。 */
export const ITEM_ERP_DELETED = "<ERP已刪除>";
export const isItemNameTagKind = (value: unknown): value is ItemNameTagKind => ITEM_NAME_TAG_KINDS.includes(value as ItemNameTagKind);
export const isItemNameTagStoredKind = (value: unknown): value is ItemNameTagStoredKind => value === "notTag" || isItemNameTagKind(value);

/** 已確認、要顯示成標籤的標籤對照（標籤文字 → 分類），隨商品查詢選項一次送到畫面。 */
export type ItemNameTagMap = Readonly<Record<string, ItemNameTagKind>>;

/** migration 0101 預先確認的正式環境標籤（與資料表種子一致）。 */
export const SEED_ITEM_NAME_TAGS: Readonly<Record<ItemNameTagStoredKind, readonly string[]>> = {
  ended: ["絕版", "停售", "停產", "無生產", "無代理", "無經銷"],
  outOfStock: ["缺書", "缺貨", "無貨", "再版中", "未出版"],
  lastFew: ["最後1本", "最後1個", "最後1片", "最後2片", "最後2尊", "最後一批", "舊價最後1本", "最後1支/暫缺"],
  changed: ["改版", "改款", "升級8冊版", "改艾功夫"],
  special: ["特訂", "需確認"],
  notTag: ["輔行訣五臟用藥法要"],
};

const LEADING_TAG = /^<([^<>]{1,20})>/;

/** 品名最開頭 <…> 之間的文字（1–20 字、不含 < >）；沒有則 null。 */
export function leadingNameTag(name: string | null | undefined): string | null {
  const m = LEADING_TAG.exec(name ?? "");
  return m ? m[1] : null;
}

/** 依規則建議分類（依序、先符合先用），都不符合回 null。 */
export function suggestItemNameTagKind(tag: string): ItemNameTagKind | null {
  if (tag.includes("最後")) return "lastFew";
  if (tag.includes("缺") || tag.includes("無貨") || tag.includes("再版") || tag.includes("未出版")) return "outOfStock";
  if (tag.includes("絕版") || tag.includes("停售") || tag.includes("停產") || ["無代理", "無經銷", "無生產"].includes(tag)) return "ended";
  if (tag.startsWith("改") || tag.includes("升級")) return "changed";
  if (tag.includes("特訂") || tag.includes("需確認")) return "special";
  return null;
}

/** 一批品名開頭出現的標籤（去重）。 */
export function collectLeadingNameTags(names: Iterable<string | null | undefined>): Set<string> {
  const tags = new Set<string>();
  for (const name of names) { const tag = leadingNameTag(name); if (tag) tags.add(tag); }
  return tags;
}

export function splitItemNameTag(name: string | null | undefined, tags: ItemNameTagMap | null | undefined): { tag: string | null; kind: ItemNameTagKind | null; rest: string } {
  const text = name ?? "";
  const m = /^<([^<>]{1,20})>\s*/.exec(text);
  const kind = m && tags && Object.hasOwn(tags, m[1]) ? tags[m[1]] : undefined;
  if (!m || !kind || m[0].length === text.length) return { tag: null, kind: null, rest: text };
  return { tag: m[1], kind, rest: text.slice(m[0].length) };
}
