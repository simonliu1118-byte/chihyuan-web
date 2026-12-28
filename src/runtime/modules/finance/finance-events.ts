/** 鈴鐺的財務提醒要開在「收款通知」；頁面還沒掛上時先記著。 */
export const FINANCE_RECEIPTS_EVENT = "cyweb:finance-receipts";
let requested = false;
export function requestFinanceReceipts() { requested = true; window.dispatchEvent(new CustomEvent(FINANCE_RECEIPTS_EVENT)); }
export function takeFinanceReceiptsRequest(): boolean { const value = requested; requested = false; return value; }
export const errorText = (error: unknown) => error instanceof Error ? error.message : "操作失敗，請稍後再試";
