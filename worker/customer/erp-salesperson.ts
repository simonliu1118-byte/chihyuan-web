import { ERP_SALESPERSON_NAME_LIMIT, type ErpSalespersonCode, type ErpSalespersonSettings } from "../../shared/erp-salesperson";
import { AuditService } from "../audit/audit-service";
import { FieldValidationError } from "../validation/fields";

/** ERP 業務人員代號的 SQL 運算式 → 網站成員 id：先看設定，再看工號相同的成員。 */
export const erpSalespersonMemberSql = (expr: string) => `coalesce((SELECT member_id FROM erp_salesperson_codes WHERE code=upper(trim(${expr}))),
  (SELECT MIN(id) FROM app_members WHERE employee_no=trim(${expr}) HAVING count(*)=1))`;

const key = (code: string) => code.trim().toUpperCase();

/** 採購人員、業務人員代號 → 成員名稱或設定的名稱。 */
export async function erpSalespersonLabels(db: D1Database, codes: readonly string[]): Promise<Map<string, string>> {
  const list = [...new Set(codes.map(key).filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await db.prepare(`SELECT c.value AS code,coalesce((SELECT name FROM erp_salesperson_codes WHERE code=c.value),
      (SELECT coalesce(display_name,employee_no) FROM app_members WHERE id=${erpSalespersonMemberSql("c.value")})) AS name FROM json_each(?) c`)
    .bind(JSON.stringify(list)).all<{ code: string; name: string | null }>();
  return new Map(rows.results.flatMap(row => row.name ? [[row.code, row.name] as const] : []));
}

/** 客戶設定 › 業務代號：最近一次客戶同步出現的代號，加上已經設定的。只讀同步紀錄，不掃客戶。 */
export async function readErpSalespeople(db: D1Database): Promise<ErpSalespersonSettings> {
  const [used, saved, members] = await Promise.all([
    db.prepare(`SELECT value->>'code' AS code,value->>'count' AS count FROM json_each((SELECT codes_json FROM customer_erp_sync_runs
      WHERE status='succeeded' AND codes_json IS NOT NULL ORDER BY started_at DESC LIMIT 1)) WHERE value->>'field'='業務人員'`).all<{ code: string; count: number }>(),
    db.prepare("SELECT code,name,member_id AS memberId FROM erp_salesperson_codes").all<ErpSalespersonCode>(),
    db.prepare("SELECT id,employee_no AS no,coalesce(display_name,employee_no,'') AS name,is_active AS active FROM app_members ORDER BY employee_no,id LIMIT 500")
      .all<{ id: number; no: string | null; name: string; active: number }>(),
  ]);
  const counts = new Map<string, number>(), set = new Map(saved.results.map(row => [row.code, row]));
  for (const row of used.results) counts.set(key(row.code), (counts.get(key(row.code)) ?? 0) + Number(row.count));
  const rows = [...new Set([...counts.keys(), ...set.keys()])].sort().map(code => {
    const own = set.get(code), same = members.results.filter(member => member.no?.trim().toUpperCase() === code), automatic = !own && same.length === 1;
    const member = own?.memberId ? members.results.find(row => row.id === own.memberId) : automatic ? same[0] : undefined;
    return { code, name: own?.name ?? null, memberId: own?.memberId ?? null, count: counts.get(code) ?? 0, label: own?.name ?? member?.name ?? null, automatic };
  });
  return { rows, members: members.results.filter(member => member.active === 1 && member.name).map(({ id, name }) => ({ id, name })) };
}

/** 儲存一個代號（名稱、成員都空白＝取消設定），並馬上套用到用這個代號的客戶。 */
export async function saveErpSalesperson(db: D1Database, input: unknown, context: { actorMemberId: number; now: string; requestId: string | null }): Promise<ErpSalespersonSettings> {
  const body = (input && typeof input === "object" ? input : {}) as { code?: unknown; name?: unknown; memberId?: unknown };
  const code = typeof body.code === "string" ? key(body.code) : "", name = typeof body.name === "string" ? body.name.trim() : "";
  const memberId = body.memberId == null ? null : Number(body.memberId), current = await readErpSalespeople(db);
  const before = current.rows.find(row => row.code === code);
  if (!before) throw new FieldValidationError({ code: "找不到這個業務代號" });
  if (name.length > ERP_SALESPERSON_NAME_LIMIT) throw new FieldValidationError({ name: `名稱最多 ${ERP_SALESPERSON_NAME_LIMIT} 個字` });
  if (memberId !== null && (name || !current.members.some(member => member.id === memberId))) throw new FieldValidationError({ memberId: "網站成員不正確" });
  if ((before.name ?? "") === name && before.memberId === memberId) return current;
  const shown = memberId === null ? name || null : current.members.find(member => member.id === memberId)!.name;
  const erpCode = "json_extract(customers.erp_profile_json,'$.fields.業務人員')", owner = erpSalespersonMemberSql(erpCode);
  await db.batch([
    name || memberId !== null
      ? db.prepare(`INSERT INTO erp_salesperson_codes(code,name,member_id,updated_at,updated_by) VALUES(?1,?2,?3,?4,?5)
          ON CONFLICT(code) DO UPDATE SET name=?2,member_id=?3,updated_at=?4,updated_by=?5`).bind(code, name || null, memberId, context.now, context.actorMemberId)
      : db.prepare("DELETE FROM erp_salesperson_codes WHERE code=?").bind(code),
    db.prepare(`UPDATE customers SET owner_employee_id=${owner},revision=revision+1,updated_at=?2
      WHERE erp_synced_at IS NOT NULL AND erp_missing_since IS NULL AND upper(trim(${erpCode}))=?1 AND owner_employee_id IS NOT ${owner}`).bind(code, context.now),
    new AuditService(db).prepareRecord({ entityType: "erp_salesperson_code", entityKey: code, action: "erp_salesperson_code.updated", actorEmployeeId: context.actorMemberId,
      occurredAt: context.now, requestId: context.requestId ?? undefined, before: { 對應: before.label ?? "未設定" }, after: { 對應: shown ?? "未設定" } }),
  ]);
  return readErpSalespeople(db);
}
