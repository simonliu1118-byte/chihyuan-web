/** 鈴鐺點進來要開哪一頁；頁面還沒掛上時先記著。 */
export type SalesOrderTarget = "pricing" | "waiting" | "problem";
export const SALES_ORDER_OPEN_EVENT = "cyweb:sales-order-open";
let requested: SalesOrderTarget | null = null;
export function requestSalesOrders(target: SalesOrderTarget) { requested = target; window.dispatchEvent(new CustomEvent(SALES_ORDER_OPEN_EVENT)); }
export function takeSalesOrderRequest(): SalesOrderTarget | null { const value = requested; requested = null; return value; }
