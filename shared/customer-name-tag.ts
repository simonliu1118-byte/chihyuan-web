/** ERP 客戶簡稱開頭的 <標籤>（目前只有 <歇業>，使用者 2026-12-29）：畫面上和商品一樣拆成標籤，資料不變。
 * 客戶名稱本身不會以 < 開頭，所以不必像品名那樣逐一確認。 */
export function splitCustomerNameTag(name: string): { tag: string | null; rest: string } {
  const match = /^<([^<>]{1,20})>\s*(?=\S)/.exec(name);
  return match ? { tag: match[1], rest: name.slice(match[0].length) } : { tag: null, rest: name };
}
