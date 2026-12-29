import type { ErpBehindSync } from "../../../shared/erp-item-query";
import { apiRequest } from "../../api/client";
import type { SupplierDetail, SupplierOrderingAction, SupplierSummary } from "../../../shared/supplier-erp-sync";

const BASE = "/api/business/ordering";
export const listSuppliers = (signal?: AbortSignal) => apiRequest<SupplierSummary[]>(`${BASE}/suppliers`, { signal });
export const loadSupplier = (id: number, signal?: AbortSignal) => apiRequest<SupplierDetail>(`${BASE}/suppliers/${id}`, { signal });
export const saveSupplier = (id: number, revision: number, fields: { siteNote: string; orderingConditions?: string }) =>
  apiRequest<SupplierDetail>(`${BASE}/suppliers/${id}`, { method: "PATCH", json: { revision, ...fields } });
export const changeSupplierOrdering = (id: number, action: SupplierOrderingAction) =>
  apiRequest<SupplierDetail>(`${BASE}/suppliers/${id}/ordering`, { method: "POST", json: { action } });
export const refreshSupplierFromErp = (id: number) => apiRequest<{ id: string; behindSync: ErpBehindSync | null }>(`${BASE}/suppliers/${id}/erp-refresh`, { method: "POST" });
