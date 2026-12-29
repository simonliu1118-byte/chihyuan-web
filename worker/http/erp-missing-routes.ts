import { ERP_MISSING_ENTITIES, ERP_MISSING_LIMIT, type ErpMissingDecision, type ErpMissingEntity } from "../../shared/erp-missing";
import { resolveAppMember } from "../auth/app-access";
import { requireIdentity } from "../auth/guard";
import { decideErpMissing, listErpMissing } from "../item/erp-missing";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { readJsonObject, RequestInputError } from "./request";
import { failure, success } from "./response";

const PATH = "/api/business/erp-missing";
/** ERP 同步查不到的資料：只有超級管理員能看、能決定（使用者 2026-12-29）。 */
export async function handleErpMissingRoute(request: Request, env: IdentityRuntimeEnv, requestId: string): Promise<Response | null> {
  if (new URL(request.url).pathname !== PATH) return null;
  const provider = identityClient(env);
  if (!provider) return failure({ code: "IDENTITY_UNAVAILABLE", message: "身分服務無法使用" }, requestId, 503);
  const gate = await requireIdentity(provider, request);
  if (!gate.ok) return failure({ code: gate.code, message: "請重新登入" }, requestId, gate.status);
  if (gate.principal.workspaceRole !== "SUPER_ADMIN") return failure({ code: "ACCESS_DENIED", message: "僅超級管理員可以處理" }, requestId, 403);
  if (request.method === "GET") return success(await listErpMissing(env.DB), requestId);
  if (request.method !== "POST") return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
  const invalid = () => failure({ code: "VALIDATION_FAILED", message: "傳送的內容不正確" }, requestId, 422);
  try {
    const body = await readJsonObject(request, 64 * 1024), rows = body.rows;
    if (body.decision !== "DELETED" && body.decision !== "KEEP" || !Array.isArray(rows) || !rows.length || rows.length > ERP_MISSING_LIMIT
      || rows.some(row => !row || typeof row !== "object" || !Object.hasOwn(ERP_MISSING_ENTITIES, String(row.entity)) || !Number.isSafeInteger(row.id))) return invalid();
    const member = await resolveAppMember(env.DB, gate.principal);
    await decideErpMissing(env.DB, body.decision as ErpMissingDecision, rows as { entity: ErpMissingEntity; id: number }[], { actor: member.id, now: new Date().toISOString(), requestId });
    return success(await listErpMissing(env.DB), requestId);
  } catch (error) { if (error instanceof RequestInputError) return invalid(); throw error; }
}
