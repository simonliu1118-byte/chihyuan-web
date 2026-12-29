import { resolveAppMember } from "../auth/app-access";
import { requireIdentity } from "../auth/guard";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { readJsonObject, RequestInputError } from "./request";
import { failure, success } from "./response";

const PATH = "/api/navigation-order";
const isKeys = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 40
  && value.every(key => typeof key === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(key)) && new Set(value).size === value.length;

/** 業務模組 order of the signed-in person (user 2026-12-30). A display preference: it grants nothing and is not audited. */
export async function handleNavigationOrderRoute(request: Request, env: IdentityRuntimeEnv, requestId: string): Promise<Response | null> {
  if (new URL(request.url).pathname !== PATH) return null;
  if (request.method !== "GET" && request.method !== "PUT")
    return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
  const client = identityClient(env);
  if (!client) return failure({ code: "IDENTITY_UNAVAILABLE", message: "身分服務暫時不可用" }, requestId, 503);
  const gate = await requireIdentity(client, request);
  if (!gate.ok) return failure({ code: gate.code, message: "請先登入" }, requestId, gate.status);

  if (request.method === "GET") {
    const row = await env.DB.prepare(
      `SELECT o.business_keys_json FROM app_members m JOIN member_navigation_orders o ON o.member_id = m.id
        WHERE m.identity_employee_id = ?1`,
    ).bind(gate.principal.employeeId).first<{ business_keys_json: string }>();
    let keys: unknown = [];
    try { keys = row ? JSON.parse(row.business_keys_json) : []; } catch { /* unreadable: the default order */ }
    return success({ keys: isKeys(keys) ? keys : [] }, requestId);
  }

  let keys: unknown;
  try { keys = (await readJsonObject(request, 4096)).keys; }
  catch (error) {
    if (error instanceof RequestInputError) return failure({ code: error.code, message: "目錄順序不正確" }, requestId, error.status);
    throw error;
  }
  if (!isKeys(keys)) return failure({ code: "NAVIGATION_ORDER_INVALID", message: "目錄順序不正確" }, requestId, 400);
  const now = new Date().toISOString();
  const member = await resolveAppMember(env.DB, gate.principal, now);
  if (!member.isActive) return failure({ code: "ACCESS_DENIED", message: "帳號未啟用" }, requestId, 403);
  await env.DB.prepare(
    `INSERT INTO member_navigation_orders(member_id, business_keys_json, updated_at) VALUES(?1, ?2, ?3)
     ON CONFLICT(member_id) DO UPDATE SET business_keys_json = excluded.business_keys_json, updated_at = excluded.updated_at`,
  ).bind(member.id, JSON.stringify(keys), now).run();
  return success({ keys }, requestId);
}
