/** ERP 品名開頭的 <標籤>（例如「<停售>勤達 PVC無粉手套(M)」）只在畫面上拆成彩色標籤，資料不變。
 * 只有白名單內的標籤才拆（user 2026-12-12）：「<輔行訣五臟用藥法要>解讀」是書名，不是標籤，照原樣顯示。 */
export type ItemNameTagKind = "ended" | "outOfStock" | "lastFew" | "changed" | "special";
const GROUPS: Record<ItemNameTagKind, readonly string[]> = {
  ended: ["絕版", "停售", "停產", "無生產", "無代理", "無經銷"],
  outOfStock: ["缺書", "缺貨", "無貨", "再版中", "未出版"],
  lastFew: ["最後1本", "最後1個", "最後1片", "最後2片", "最後2尊", "最後一批", "舊價最後1本", "最後1支/暫缺"],
  changed: ["改版", "改款", "升級8冊版", "改艾功夫"],
  special: ["特訂", "需確認"],
};
const KIND = new Map<string, ItemNameTagKind>(Object.entries(GROUPS).flatMap(([kind, tags]) => tags.map(tag => [tag, kind as ItemNameTagKind])));

export function splitItemNameTag(name: string | null | undefined): { tag: string | null; kind: ItemNameTagKind | null; rest: string } {
  const text = name ?? "";
  const m = /^<([^<>]{1,20})>\s*/.exec(text);
  const kind = m ? KIND.get(m[1]) : undefined;
  if (!m || !kind || m[0].length === text.length) return { tag: null, kind: null, rest: text };
  return { tag: m[1], kind, rest: text.slice(m[0].length) };
}
