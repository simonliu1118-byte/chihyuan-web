import type {
  SalesOrderAction, SalesOrderBatchAction, SalesOrderCustomer, SalesOrderCustomerInfo, SalesOrderDesk, SalesOrderDetail, SalesOrderInput, SalesOrderItemInfo, SalesOrderListPage, SalesOrderSettings,
} from "../../../shared/sales-work-order";
import { apiRequest } from "../../api/client";

const BASE = "/api/business/orders";
export interface SalesOrderQuery { scope: "mine" | "all"; q: string; statuses: readonly string[]; from: string; to: string }

/** 給 useLoadMore 用的一頁。 */
export async function searchSalesOrders(query: SalesOrderQuery & { cursor?: string }) {
  const params = new URLSearchParams({ scope: query.scope });
  for (const [key, value] of [["q", query.q], ["from", query.from], ["to", query.to], ["cursor", query.cursor ?? ""]] as const) if (value) params.set(key, value);
  query.statuses.forEach(status => params.append("status", status));
  const page = await apiRequest<SalesOrderListPage>(`${BASE}?${params}`);
  return { items: page.rows, nextCursor: page.nextCursor, clock: page.clock, searchedFrom: page.searchedFrom };
}
export const loadSalesOrder = (id: number) => apiRequest<SalesOrderDetail>(`${BASE}/${id}`);
export const createSalesOrder = (input: SalesOrderInput & { requestKey: string }) => apiRequest<SalesOrderDetail>(BASE, { method: "POST", json: input });
export const updateSalesOrder = (id: number, revision: number, input: SalesOrderInput) => apiRequest<SalesOrderDetail>(`${BASE}/${id}`, { method: "PATCH", json: { ...input, revision } });
export interface SalesOrderActionInput { reason?: string; erpNo?: string; prices?: { line: number; price: number }[] }
export const actOnSalesOrder = (id: number, revision: number, action: SalesOrderAction, extra: SalesOrderActionInput = {}) =>
  apiRequest<SalesOrderDetail>(`${BASE}/${id}/actions`, { method: "POST", json: { ...extra, action, revision } });

export const searchSalesOrderCustomers = (q: string) => apiRequest<SalesOrderCustomer[]>(`${BASE}/customers?q=${encodeURIComponent(q)}`);
export const loadSalesOrderCustomer = (id: number) => apiRequest<SalesOrderCustomerInfo>(`${BASE}/customer-info?id=${id}`);
export const loadSalesOrderItems = (codes: readonly string[]) => apiRequest<SalesOrderItemInfo[]>(`${BASE}/item-info?${new URLSearchParams(codes.map(code => ["itemNo", code]))}`);

export const loadSalesOrderDesk = () => apiRequest<SalesOrderDesk>(`${BASE}/desk`);
export const batchSalesOrders = (action: SalesOrderBatchAction, orders: { id: number; revision: number }[]) =>
  apiRequest<{ done: number; skipped: number }>(`${BASE}/batch`, { method: "POST", json: { action, orders } });
export interface SalesOrderSettingsState { settings: SalesOrderSettings; revision: number }
export const loadSalesOrderSettings = () => apiRequest<SalesOrderSettingsState>(`${BASE}/settings`);
export const saveSalesOrderSettings = (settings: SalesOrderSettings, revision: number) => apiRequest<SalesOrderSettingsState>(`${BASE}/settings`, { method: "PUT", json: { ...settings, revision } });
