/** 代工單左側清單：狀態篩選與列文字（純函式，方便測試）。 */
export interface OrderListRow {
  outsourcing_ref: string;
  contractor_id: number;
  contractor_name_snapshot: string;
  order_date: string;
  statusCode: string;
  flags: readonly string[];
  products: readonly { item_name: string }[];
}

/** 未結案／全部；勾了流程狀態（待發料、生產中…已結案）時只看勾的，任一符合即列出。 */
export type OrderScope = "open" | "all";
export function orderMatchesFilter(row: OrderListRow, scope: OrderScope, statuses: readonly string[] = []): boolean {
  if (statuses.length) return statuses.some((code) => row.flags.includes(code));
  return scope === "all" || row.statusCode !== "closed";
}

export function orderMatchesSearch(row: OrderListRow, search: string): boolean {
  return !search || row.outsourcing_ref.includes(search) || row.contractor_name_snapshot.includes(search);
}

export function orderFilterCounts(rows: readonly OrderListRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) for (const flag of row.flags) counts[flag] = (counts[flag] ?? 0) + 1;
  return counts;
}

/** 廠商名稱；同一天、同一廠商有多張時，後面用括號加第一個成品名稱以便分辨。 */
export function orderRowName(rows: readonly OrderListRow[], row: OrderListRow): string {
  const same = rows.filter((other) => other.order_date === row.order_date && other.contractor_id === row.contractor_id).length > 1;
  return row.contractor_name_snapshot + (same && row.products[0] ? "(" + row.products[0].item_name + ")" : "");
}
