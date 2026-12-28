import { apiRequest } from "../../api/client";
import type { FinanceCustomerOption, FinanceSync, PayableList, PayableMarkInput, PayableRow, ReceiptAction, ReceiptDetail, ReceiptInput, ReceiptList, ReceivableList } from "../../../shared/finance";

const BASE = "/api/business/finance";
export const loadReceivables = (signal?: AbortSignal) => apiRequest<ReceivableList>(`${BASE}/receivables`, { signal });
export const loadCustomerReceivables = (code: string, signal?: AbortSignal) =>
  apiRequest<ReceivableList>(`${BASE}/receivables/customers/${encodeURIComponent(code)}`, { signal });
export const loadReceivableSync = () => apiRequest<FinanceSync>(`${BASE}/receivables/sync`);
export const refreshReceivables = () => apiRequest<FinanceSync>(`${BASE}/receivables/refresh`, { method: "POST" });

export const searchFinanceCustomers = (q: string, signal?: AbortSignal) =>
  apiRequest<FinanceCustomerOption[]>(`${BASE}/customers?q=${encodeURIComponent(q)}`, { signal });
export const loadReceipts = (query: { scope: string; from: string; to: string }) =>
  apiRequest<ReceiptList>(`${BASE}/receipts?${new URLSearchParams(query)}`);
export const loadReceipt = (id: number, signal?: AbortSignal) => apiRequest<ReceiptDetail>(`${BASE}/receipts/${id}`, { signal });
function receiptForm(payload: object, photo: Blob | null) {
  const form = new FormData();
  form.set("payload", JSON.stringify(payload));
  if (photo) form.set("photo", photo, "photo.jpg");
  return form;
}
export const createReceipt = (input: ReceiptInput & { confirmDuplicate: boolean }, photo: Blob | null) =>
  apiRequest<ReceiptDetail>(`${BASE}/receipts`, { method: "POST", body: receiptForm(input, photo) });
export const updateReceipt = (id: number, input: ReceiptInput & { revision: number; removePhoto: boolean }, photo: Blob | null) =>
  apiRequest<ReceiptDetail>(`${BASE}/receipts/${id}`, { method: "PATCH", body: receiptForm(input, photo) });
export const actOnReceipt = (id: number, revision: number, action: ReceiptAction, note: string) =>
  apiRequest<ReceiptDetail>(`${BASE}/receipts/${id}/actions`, { method: "POST", json: { revision, action, note } });
export const markReceiptSeen = (id: number) => apiRequest<{ seen: true }>(`${BASE}/receipts/${id}/seen`, { method: "POST" });
/** 照片要登入才看得到，所以用 fetch 取回再轉成暫時網址；用完要 revoke。 */
export async function loadReceiptPhoto(id: number): Promise<string> {
  const response = await fetch(`${BASE}/receipts/${id}/photo`, { credentials: "same-origin" });
  if (!response.ok) throw new Error("照片載入失敗");
  return URL.createObjectURL(await response.blob());
}

export const loadPayables = (signal?: AbortSignal) => apiRequest<PayableList>(`${BASE}/payables`, { signal });
export const markPayables = (input: PayableMarkInput) => apiRequest<{ rows: PayableRow[] }>(`${BASE}/payables/marks`, { method: "POST", json: input });
export const clearPayableMarks = (payableNos: string[]) => apiRequest<{ rows: PayableRow[] }>(`${BASE}/payables/marks/clear`, { method: "POST", json: { payableNos } });
