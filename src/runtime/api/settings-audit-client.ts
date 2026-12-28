import type { SettingsSnapshot } from "../../../shared/settings";
import { apiRequest } from "../../api/client";

export interface AuditActor {
  id:number;employeeNo:string|null;displayName:string|null;
}
export interface AuditEvent {
  id: number; entityType: string; entityKey: string; action: string;
  actorEmployeeId: number | null; actor: AuditActor | null; occurredAt: string;
  statusFrom: string | null; statusTo: string | null;
  requestId: string | null; before: Record<string, unknown> | null;
  after: Record<string, unknown> | null; metadata: Record<string, unknown> | null;
  /** Looked up by the server when read, e.g. 品號 品名 of a price change. */
  subject?: string | null;
}
export function loadSettings(): Promise<SettingsSnapshot> {
  return apiRequest("/api/admin/settings", { method: "GET" });
}
export function saveSetting(path: string, method: "POST" | "PATCH" | "PUT", input: unknown): Promise<{ saved: true }> {
  return apiRequest(`/api/admin/settings/${path}`, { method, json: input });
}
/** Delete one unused structural lookup (V0.9.100). */
export function deleteSetting(path: string): Promise<{ deleted: true }> {
  return apiRequest(`/api/admin/settings/${path}`, { method: "DELETE" });
}
export function loadAudit(query: Record<string, string>): Promise<{ events: AuditEvent[]; nextCursor: string | null; actors: AuditActor[]; names?: Record<string, Record<string, string>> }> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value.trim()) params.set(key, value.trim());
  return apiRequest(`/api/admin/audit?${params}`, { method: "GET" });
}
