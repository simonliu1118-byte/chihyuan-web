import type { ErpSyncKind, ErpSyncOverview, ErpSyncRun } from "../../../shared/erp-sync-center";
import { apiRequest } from "../../api/client";

const BASE = "/api/erp/sync";
export const loadErpSync = (signal?: AbortSignal) => apiRequest<ErpSyncOverview>(BASE, { signal });
export const saveErpSyncTimes = (times: Partial<Record<ErpSyncKind, string>>, limit: number) => apiRequest<ErpSyncOverview>(BASE, { method: "PUT", json: { times, limit } });
export const startErpSync = (kind: ErpSyncKind) => apiRequest<{ started: true }>(`${BASE}/${kind}`, { method: "POST" });
export const recheckMissingItems = () => apiRequest<{ started: true }>(`${BASE}/missing-items`, { method: "POST" });
export const loadErpSyncRuns = (kind: ErpSyncKind, signal?: AbortSignal) => apiRequest<{ runs: ErpSyncRun[] }>(`${BASE}/${kind}`, { signal });
