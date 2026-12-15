import { validApplicationOrder } from "../../shared/application-order";
import { resolveAppMember } from "../auth/app-access";
import { requireIdentity } from "../auth/guard";
import { normalizedApplicationId } from "../identity/provider-transport";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { failure, success } from "./response";

/**
 * Order of the registered Apps (V0.33.52). CY Web keeps its own ordered list of application ids in
 * application_display_order; CYID is untouched. Only the Workspace SUPER_ADMIN reads or changes it
 * here (the same people who see 帳號與權限 → 系統與安全); the sidebar reads it through loadApplicationOrder.
 *
 *   GET /api/identity/admin/application-order    { order: string[] }
 *   PUT /api/identity/admin/application-order    body { order: string[] } replaces the whole list and writes one audit event.
 */
const PATH = "/api/identity/admin/application-order";

/** Saved ids, first to last. A read failure answers an empty list so the sidebar falls back to alphabetical. */
export async function loadApplicationOrder(db: D1Database | undefined): Promise<string[]> {
  if (!db) return [];
  try {
    const rows = await db.prepare("SELECT application_id FROM application_display_order ORDER BY position").all<{ application_id: string }>();
    return (rows.results ?? []).map(row => row.application_id);
  } catch { return []; }
}

export async function handleApplicationOrderRoute(request: Request, env: IdentityRuntimeEnv, requestId: string): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== PATH) return null;
  if (request.method !== "GET" && request.method !== "PUT") return new Response(null, { status: 405, headers: { allow: "GET, PUT" } });
  const provider = identityClient(env);
  if (!provider) return failure({ code: "IDENTITY_UNAVAILABLE", message: "Identity provider is unavailable" }, requestId, 503);
  const gate = await requireIdentity(provider, request);
  if (!gate.ok) return failure({ code: gate.code, message: "Authentication required" }, requestId, gate.status);
  if (gate.principal.workspaceRole !== "SUPER_ADMIN") {
    return failure({ code: "ACCESS_DENIED", message: "只有超級管理員能調整系統順序。" }, requestId, 403);
  }
  if (request.method === "GET") return success({ order: await loadApplicationOrder(env.DB) }, requestId);

  const raw = await request.json().catch(() => null) as { order?: unknown } | null;
  const core = normalizedApplicationId(env);
  if (!validApplicationOrder(raw?.order) || (core && raw.order.includes(core))) {
    return failure({ code: "INVALID_APPLICATION_ORDER", message: "系統順序資料不正確，請重新整理後再試。" }, requestId, 400);
  }
  const order = raw.order;
  const before = await loadApplicationOrder(env.DB);
  if (before.length === order.length && before.every((id, index) => id === order[index])) return success({ order }, requestId);
  const now = new Date().toISOString();
  const actor = await resolveAppMember(env.DB, gate.principal, now);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM application_display_order"),
    ...order.map((id, index) => env.DB.prepare("INSERT INTO application_display_order(application_id,position,updated_at,updated_by) VALUES(?1,?2,?3,?4)").bind(id, index + 1, now, actor.id)),
    env.DB.prepare(`INSERT INTO audit_events(entity_type, entity_key, action, actor_employee_id, occurred_at, request_id, before_json, after_json, metadata_json)
      VALUES('application_order','sidebar','application_order.updated',?1,?2,?3,?4,?5,NULL)`)
      .bind(actor.id, now, requestId, JSON.stringify({ order: before }), JSON.stringify({ order })),
  ]);
  return success({ order }, requestId);
}
