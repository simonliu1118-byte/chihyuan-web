import { requireModuleAccess } from "../auth/guard";
import { AuditService } from "../audit/audit-service";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { failure, success } from "./response";
import { queueSupplierRefresh, startSupplierSync, supplierSyncRuns } from "../supplier/supplier-erp-sync";
import { changeSupplierOrdering, supplierOrdering } from "../supplier/supplier-ordering";
import { ORDERING_CONDITIONS_LIMIT, purchaserEmployeeNo, SUPPLIER_NOTE_LIMIT, SUPPLIER_ORDERING_ACTIONS, type ErpSupplierProfile, type SupplierDetail, type SupplierOrdering, type SupplierOrderingAction, type SupplierSummary } from "../../shared/supplier-erp-sync";

/**
 * 叫貨 › 供應商（V0.34.30，使用者 2026-12-27）：ERP 同步來的供應廠商，清單＋明細。ERP 欄位只讀，網站存備註與叫貨條件。
 * 權限跟叫貨同一個（ORDERING）；全量同步只有管理員能看、能手動提出。要叫貨的供應商在這裡加入（V0.34.43）。
 */
type Row = { id: number; supplier_no: string; short_name: string; full_name: string|null; tax_id: string|null;
  erp_profile_json: string; erp_synced_at: string; erp_missing_since: string|null; site_note: string; revision: number;
  updated_at: string; updated_by_name: string|null; purchaser_name: string|null };
const LIST_LIMIT = 3000;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function summary(row: Row): SupplierSummary {
  const profile = JSON.parse(row.erp_profile_json) as ErpSupplierProfile, f = profile.fields;
  return { id: row.id, supplierNo: row.supplier_no, shortName: row.short_name, fullName: row.full_name, taxId: row.tax_id,
    category: f.廠商分類 ?? null, categoryName: f.廠商分類名稱 ?? null, paymentTerm: f.付款條件 ?? null, paymentTermName: f.付款條件名稱 ?? null,
    purchaser: f.採購人員 ?? null, purchaserName: row.purchaser_name ?? f.人員名稱 ?? null, erpMissingSince: row.erp_missing_since };
}
function detail(row: Row, ordering: SupplierOrdering | null): SupplierDetail {
  return { ...summary(row), erpProfile: JSON.parse(row.erp_profile_json) as ErpSupplierProfile, erpSyncedAt: row.erp_synced_at,
    siteNote: row.site_note, ordering, revision: row.revision, updatedAt: row.updated_at, updatedBy: row.updated_by_name };
}

async function rowsOf(db: D1Database, where: string, ...args: unknown[]) {
  const all = (await db.prepare(`SELECT s.*,(SELECT COALESCE(m.display_name,m.employee_no) FROM app_members m WHERE m.id=s.updated_by) updated_by_name
    FROM suppliers s ${where}`).bind(...args).all<Omit<Row, "purchaser_name">>()).results;
  // 採購人員對到網站成員就顯示網站名稱（舊編號對照同客戶的業務人員）；對不到就照 ERP 的人員名稱。
  const codes = [...new Set(all.map(row => purchaserEmployeeNo(JSON.parse(row.erp_profile_json))).filter((code): code is string => !!code))];
  const names = new Map<string, string>();
  if (codes.length) for (const member of (await db.prepare(`SELECT employee_no,COALESCE(display_name,employee_no) name FROM app_members
      WHERE employee_no IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(codes)).all<{employee_no: string; name: string}>()).results)
    names.set(member.employee_no, member.name);
  return all.map(row => ({ ...row, purchaser_name: names.get(purchaserEmployeeNo(JSON.parse(row.erp_profile_json)) ?? "") ?? null }));
}

export async function handleSupplierRoute(request: Request, env: IdentityRuntimeEnv, requestId: string): Promise<Response|null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/business\/ordering\//, "");
  if (!url.pathname.startsWith("/api/business/ordering/") || !/^(suppliers(\/\d+(\/(erp-refresh|ordering))?)?|supplier-sync)$/.test(path)) return null;
  const provider = identityClient(env);
  if (!provider) return failure({ code: "IDENTITY_UNAVAILABLE", message: "身分服務無法使用" }, requestId, 503);
  const gate = await requireModuleAccess(provider, env.DB, request, "ORDERING");
  if (!gate.ok) return failure({ code: gate.code, message: "沒有叫貨權限" }, requestId, gate.status);
  const db = env.DB, now = new Date().toISOString(), actor = gate.member.id;
  const admin = gate.principal.workspaceRole !== "USER";

  if (path === "supplier-sync") {
    if (!admin) return failure({ code: "ACCESS_DENIED", message: "僅管理員可管理 ERP 同步" }, requestId, 403);
    if (request.method === "GET") {
      const agent = await db.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version: string|null}>();
      return success({ runs: await supplierSyncRuns(db, 20), agentVersion: agent?.agent_version ?? null }, requestId);
    }
    if (request.method === "POST") {
      const id = await startSupplierSync(db, now, "manual", actor);
      if (!id) return failure({ code: "SUPPLIER_SYNC_ACTIVE", message: "已有供應商全量同步在排隊或執行中" }, requestId, 409);
      return success({ id }, requestId, { status: 202 });
    }
    return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
  }
  if (path === "suppliers") {
    if (request.method !== "GET") return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
    // 依廠商代號 A→Z（使用者 2026-12-27，比照客戶）。ERP 已刪除的也列，畫面上可篩。
    const rows = await rowsOf(db, `ORDER BY s.supplier_no COLLATE NOCASE,s.id LIMIT ${LIST_LIMIT + 1}`);
    if (rows.length > LIST_LIMIT) return failure({ code: "SUPPLIER_LIMIT", message: "供應商超過清單上限" }, requestId, 409);
    return success(rows.map(summary), requestId);
  }
  const id = Number(/^suppliers\/(\d+)/.exec(path)![1]);
  if (!Number.isSafeInteger(id) || id < 1) return failure({ code: "NOT_FOUND", message: "找不到這家供應商" }, requestId, 404);
  if (path.endsWith("/erp-refresh")) {
    if (request.method !== "POST") return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
    const queued = await queueSupplierRefresh(db, id, actor, now);
    if ("id" in queued) return success({ id: queued.id }, requestId, { status: 202 });
    if (queued.error === "NOT_FOUND") return failure({ code: "NOT_FOUND", message: "找不到這家供應商" }, requestId, 404);
    return failure({ code: "ERP_AGENT_OUTDATED", message: "公司電腦的查詢程式版本太舊，還不能更新供應商" }, requestId, 409);
  }
  const read = async () => {
    const [[row], ordering] = await Promise.all([rowsOf(db, "WHERE s.id=?", id), supplierOrdering(db, id)]);
    return row ? detail(row, ordering) : null;
  };
  if (path.endsWith("/ordering")) {
    if (request.method !== "POST") return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
    if (gate.principal.workspaceRole !== "SUPER_ADMIN") return failure({ code: "ACCESS_DENIED", message: "僅超級管理員可調整叫貨廠商" }, requestId, 403);
    const action = (await request.json().catch(() => null) as { action?: unknown } | null)?.action as SupplierOrderingAction;
    if (!SUPPLIER_ORDERING_ACTIONS.includes(action)) return failure({ code: "VALIDATION_FAILED", message: "不支援的操作" }, requestId, 422);
    const supplier = await db.prepare("SELECT id,supplier_no,short_name,erp_missing_since FROM suppliers WHERE id=?").bind(id)
      .first<{ id: number; supplier_no: string; short_name: string; erp_missing_since: string | null }>();
    if (!supplier) return failure({ code: "NOT_FOUND", message: "找不到這家供應商" }, requestId, 404);
    const refused = await changeSupplierOrdering(db, supplier, action, { actor, now, requestId });
    return refused ? failure({ code: refused.code, message: refused.message }, requestId, refused.status) : success((await read())!, requestId);
  }
  if (request.method === "GET") {
    const row = await read();
    return row ? success(row, requestId) : failure({ code: "NOT_FOUND", message: "找不到這家供應商" }, requestId, 404);
  }
  if (request.method === "PATCH") {
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const note = typeof body?.siteNote === "string" ? body.siteNote.replace(/\r\n?/g, "\n").trim() : null;
    if (!body || !Number.isSafeInteger(body.revision) || note === null || note.length > SUPPLIER_NOTE_LIMIT
        || CONTROL.test(note))
      return failure({ code: "VALIDATION_FAILED", message: `網站備註不正確（最多 ${SUPPLIER_NOTE_LIMIT} 字）` }, requestId, 422);
    const conditions = body.orderingConditions === undefined ? null : typeof body.orderingConditions === "string" ? body.orderingConditions.trim() : "\0";
    if (conditions !== null && (conditions.length > ORDERING_CONDITIONS_LIMIT || CONTROL.test(conditions)))
      return failure({ code: "VALIDATION_FAILED", message: `叫貨條件不正確（最多 ${ORDERING_CONDITIONS_LIMIT} 字）` }, requestId, 422);
    const result = await db.batch([
      // 叫貨條件存在叫貨廠商上，版本跟著供應商一起檢查。
      db.prepare(`UPDATE ordering_sources SET conditions=?1,updated_at=?2 WHERE supplier_id=?3 AND ?1 IS NOT NULL
        AND EXISTS(SELECT 1 FROM suppliers WHERE id=?3 AND revision=?4)`).bind(conditions, now, id, body.revision),
      db.prepare(`UPDATE suppliers SET site_note=?1,revision=revision+1,updated_at=?2,updated_by=?3 WHERE id=?4 AND revision=?5`)
        .bind(note, now, actor, id, body.revision),
      new AuditService(db).prepareRecord({ entityType: "supplier", entityKey: String(id), action: "supplier.note_updated",
        actorEmployeeId: actor, requestId, after: { siteNote: note, ...(conditions === null ? {} : { orderingConditions: conditions }) } }, { sql: "changes() = 1" }),
    ]);
    if (result[1].meta.changes !== 1) {
      const exists = await db.prepare("SELECT 1 FROM suppliers WHERE id=?").bind(id).first();
      return exists ? failure({ code: "VERSION_CONFLICT", message: "資料已被更新，請重新載入" }, requestId, 409)
        : failure({ code: "NOT_FOUND", message: "找不到這家供應商" }, requestId, 404);
    }
    return success((await read())!, requestId);
  }
  return failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
}
