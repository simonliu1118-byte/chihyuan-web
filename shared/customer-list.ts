import type { CustomerSummary } from "./customer";
import { asciiLower, compareText } from "./list-snapshot";

/** 客戶清單的一列；分類、地區、狀態只存編號，名稱由查詢選項取得。不含電話、地址、聯絡人。 */
export interface CustomerListRow {
  id: number;
  customerNo: string | null;
  shortName: string;
  categoryId: number | null;
  regionId: number | null;
  ownerId: number | null;
  statusId: number | null;
  /** ERP 有填業務人員（對不到網站成員時負責業務空白，但不算待補）。 */ hasSalesperson: boolean;
  deleted: boolean;
  /** 已轉小寫、可搜尋的內容：客戶編號、簡稱、全名、統編。 */ search: readonly string[];
}

const searchable = (values: readonly (string | null)[]) => values.filter((value): value is string => Boolean(value)).map(asciiLower);

/** 順序與 worker/lists/list-snapshot.ts 的 customers 欄位一致。 */
export function customerListRow(raw: unknown): CustomerListRow {
  const [id, customerNo, shortName, fullName, taxId, categoryId, regionId, ownerId, statusId, salesperson, deleted] = raw as
    [number, string | null, string, string | null, string | null, number | null, number | null, number | null, number | null, number, number];
  return { id, customerNo, shortName, categoryId, regionId, ownerId, statusId, hasSalesperson: salesperson === 1, deleted: deleted === 1,
    search: searchable([customerNo, shortName, fullName, taxId]) };
}

export function customerRowFromSummary(row: CustomerSummary): CustomerListRow {
  return { id: row.id, customerNo: row.customerNo, shortName: row.shortName, categoryId: row.category?.id ?? null, regionId: row.region?.id ?? null,
    ownerId: row.ownerEmployee?.id ?? null, statusId: row.status?.id ?? null, hasSalesperson: Boolean(row.erpSalesperson), deleted: Boolean(row.erpMissingSince),
    search: searchable([row.customerNo, row.shortName, row.fullName, row.taxId]) };
}

/** 有代號的依代號；沒有代號的排最後，新的在前。 */
export function compareCustomers(a: CustomerListRow, b: CustomerListRow): number {
  if (a.customerNo === null || b.customerNo === null) return Number(a.customerNo === null) - Number(b.customerNo === null) || b.id - a.id;
  return compareText(a.customerNo, b.customerNo) || b.id - a.id;
}

export interface CustomerListCriteria {
  q: string; categoryIds: readonly number[]; regionIds: readonly number[]; statusIds: readonly number[]; ownerIds: readonly number[];
  erpDeleted: boolean; hasCode: "all" | "yes" | "no";
}

/** 與 `CustomerRepository.search` 相同的條件；scripts/list-snapshot.test.mjs 逐一比對兩邊的結果。 */
export function filterCustomers(rows: readonly CustomerListRow[], criteria: CustomerListCriteria): CustomerListRow[] {
  const keyword = asciiLower(criteria.q.trim());
  const any = (ids: readonly number[], id: number | null) => !ids.length || (id !== null && ids.includes(id));
  return rows.filter(row => {
    if (criteria.erpDeleted) {
      if (!row.deleted && !(criteria.statusIds.length && any(criteria.statusIds, row.statusId))) return false;
    } else if (row.deleted || !any(criteria.statusIds, row.statusId)) return false;
    if (!any(criteria.categoryIds, row.categoryId) || !any(criteria.regionIds, row.regionId) || !any(criteria.ownerIds, row.ownerId)) return false;
    if (criteria.hasCode !== "all" && (row.customerNo !== null) !== (criteria.hasCode === "yes")) return false;
    return !keyword || row.search.some(text => text.includes(keyword));
  });
}
