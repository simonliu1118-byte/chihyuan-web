import { ERP_SYNC_KINDS, isErpSyncKind, validSyncTime, type ErpSyncKind } from "../../shared/erp-sync-center";
import { requireIdentity } from "../auth/guard";
import { resolveAppMember } from "../auth/app-access";
import { recheckMissingItems, saveSyncTimes, startSync, syncHistory, syncOverview } from "../erp/sync-center";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { failure, success } from "./response";

const BASE = "/api/erp/sync";
/** 帳號與系統 › ERP 同步（使用者 2026-12-30）：管理員以上。取代商品、客戶、供應商各自的 erp-sync 路徑。 */
export async function handleErpSyncRoute(request: Request, env: IdentityRuntimeEnv, requestId: string): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path !== BASE && !path.startsWith(BASE + "/")) return null;
  const provider = identityClient(env);
  if (!provider) return failure({ code: "IDENTITY_UNAVAILABLE", message: "帳號服務暫時無法使用" }, requestId, 503);
  const gate = await requireIdentity(provider, request);
  if (!gate.ok) return failure({ code: gate.code, message: "需要有效登入" }, requestId, gate.status);
  const member = gate.principal.workspaceRole === "USER" ? null : await resolveAppMember(env.DB, gate.principal);
  if (!member) return failure({ code: "ACCESS_DENIED", message: "僅管理員可管理 ERP 同步" }, requestId, 403);
  const db = env.DB, now = new Date().toISOString(), target = path.slice(BASE.length + 1);
  if (!target) {
    if (request.method === "GET") return success(await syncOverview(db), requestId);
    if (request.method === "PUT") {
      const body = await request.json().catch(() => null) as { times?: unknown; limit?: unknown } | null;
      const times = body?.times && typeof body.times === "object" && !Array.isArray(body.times) ? body.times as Record<string, unknown> : null;
      if (!times || !Object.entries(times).every(([kind, time]) => isErpSyncKind(kind) && validSyncTime(time)))
        return failure({ code: "VALIDATION_FAILED", message: "開始時間不正確" }, requestId, 422);
      const limit = body?.limit ?? null;
      if (limit !== null && (!Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 1000))
        return failure({ code: "VALIDATION_FAILED", message: "每晚個數請填 1～1000" }, requestId, 422);
      await saveSyncTimes(db, { times: times as Partial<Record<ErpSyncKind, string>>, limit: limit as number | null }, { actor: member.id, now, requestId });
      return success(await syncOverview(db), requestId);
    }
  }
  if (target === "missing-items" && request.method === "POST") {
    const refused = await recheckMissingItems(db, now);
    return refused ? failure(refused, requestId, 409) : success({ started: true }, requestId, { status: 202 });
  }
  const kind = ERP_SYNC_KINDS.find(value => value === target);
  if (!kind) return failure({ code: "NOT_FOUND", message: "找不到這個同步項目" }, requestId, 404);
  if (request.method === "GET") return success({ runs: await syncHistory(db, kind) }, requestId);
  if (request.method === "POST") {
    const refused = await startSync(db, kind, now, member.id);
    return refused ? failure(refused, requestId, 409) : success({ started: true }, requestId, { status: 202 });
  }
  return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
}
