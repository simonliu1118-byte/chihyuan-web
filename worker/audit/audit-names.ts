import type { AuditEventRecord } from "./audit-service";

/**
 * Names for the ids inside audit records, looked up when a page is read (V0.34.45). Records keep only ids,
 * so 異動紀錄 could not say which item a price change belonged to. Primary-key reads for one page of events.
 */
type Names = Record<string, Record<string, string>>;
type Ref = { group: string; id: string };

const join = (...parts: string[]) => `trim(${parts.map(part => `COALESCE(${part},'')`).join("||' '||")})`;
const SOURCES: Record<string, { sql: string; text?: boolean }> = {
  items: { sql: `SELECT id k,${join("item_no", "name")} n FROM items WHERE id` },
  customers: { sql: `SELECT id k,${join("customer_no", "short_name")} n FROM customers WHERE id` },
  suppliers: { sql: `SELECT id k,${join("supplier_no", "short_name")} n FROM suppliers WHERE id` },
  employees: { sql: "SELECT id k,COALESCE(display_name,employee_no) n FROM app_members WHERE id" },
  identities: { sql: "SELECT identity_employee_id k,COALESCE(display_name,employee_no) n FROM app_members WHERE identity_employee_id", text: true },
  hrEmployees: { sql: `SELECT id k,${join("employee_no", "name")} n FROM hr_employees WHERE id` },
  hrEmployeeNos: { sql: `SELECT employee_no k,${join("employee_no", "name")} n FROM hr_employees WHERE employee_no`, text: true },
  stores: { sql: "SELECT id k,name n FROM hr_stores WHERE id" },
  jobTitles: { sql: "SELECT id k,name n FROM hr_job_titles WHERE id" },
  leaveTypes: { sql: "SELECT id k,name n FROM hr_leave_types WHERE id" },
  platforms: { sql: "SELECT id k,name n FROM item_web_platforms WHERE id" },
  groups: { sql: "SELECT id k,name n FROM module_access_groups WHERE id" },
  contractors: { sql: "SELECT id k,display_name n FROM contractors WHERE id" },
  sources: { sql: "SELECT id k,name n FROM ordering_sources WHERE id" },
  visits: { sql: `SELECT v.id k,${join("c.customer_no", "c.short_name", "v.subject")} n FROM customer_visits v JOIN customers c ON c.id=v.customer_id WHERE v.id` },
  quotes: { sql: `SELECT q.id k,${join("c.short_name", "q.item_no_snapshot", "q.item_name_snapshot")} n FROM customer_item_quotes q JOIN customers c ON c.id=q.customer_id WHERE q.id` },
  receipts: { sql: `SELECT id k,${join("customer_no", "customer_name")} n FROM finance_receipt_notices WHERE id` },
  defects: { sql: `SELECT id k,${join("customer_name_snapshot", "item_no_snapshot", "item_name_snapshot")} n FROM defect_reports WHERE id` },
  salesOrders: { sql: `SELECT id k,${join("customer_no", "customer_name", "COALESCE(erp_no,replace(date(created_at,'+8 hours'),'-','/'))")} n FROM sales_work_orders WHERE id` },
  workLogs: { sql: `SELECT w.id k,${join("COALESCE(m.display_name,m.employee_no)", "replace(w.log_date,'-','/')")} n FROM work_logs w LEFT JOIN app_members m ON m.id=w.employee_id WHERE w.id` },
  recipes: { sql: `SELECT b.id k,${join("i.item_no", "i.name")} n FROM bom_recipes b JOIN items i ON i.id=b.finished_item_id WHERE b.id` },
  statements: { sql: `SELECT s.id k,${join("c.display_name", "replace(s.period_month,'-','/')")} n FROM outsourcing_statements s JOIN contractors c ON c.id=s.contractor_id WHERE s.id` },
  orderings: { sql: `SELECT o.id k,${join("s.name", "replace(COALESCE(date(o.sent_at,'+8 hours'),o.planned_send_date),'-','/')")} n FROM ordering_orders o JOIN ordering_sources s ON s.id=o.source_id WHERE o.id` },
  equipment: { sql: `SELECT id k,${join("customer_code", "customer_name")} n FROM store_equipment_records WHERE id` },
  maintenance: { sql: `SELECT id k,${join("customer_code", "customer_name")} n FROM store_maintenance_visits WHERE id` },
  repairs: { sql: `SELECT id k,${join("customer_name", "product_text")} n FROM store_repairs WHERE id` },
  storeOrders: { sql: `SELECT id k,${join("customer_name", "replace(order_date,'-','/')")} n FROM store_customer_orders WHERE id` },
  blacklist: { sql: `SELECT id k,name n FROM store_blacklist WHERE id` },
  leaveBatches: { sql: `SELECT l.batch_id k,${join("e.employee_no", "e.name", "replace(MIN(l.work_date),'-','/')")} n FROM hr_leave_records l JOIN hr_employees e ON e.id=l.employee_id WHERE l.batch_id`, text: true },
  leaveRecords: { sql: `SELECT l.id k,${join("e.employee_no", "e.name", "replace(l.work_date,'-','/')")} n FROM hr_leave_records l JOIN hr_employees e ON e.id=l.employee_id WHERE l.id` },
  annualLeaves: { sql: `SELECT a.id k,${join("e.employee_no", "e.name")} n FROM hr_annual_leave_years a JOIN hr_employees e ON e.id=a.employee_id WHERE a.id` },
  payrollRuns: { sql: `SELECT p.id k,${join("e.employee_no", "e.name", "replace(p.month,'-','/')")} n FROM hr_payroll_runs p JOIN hr_employees e ON e.id=p.employee_id WHERE p.id` },
  compGrants: { sql: `SELECT g.id k,${join("e.employee_no", "e.name")} n FROM hr_comp_time_grants g JOIN hr_employees e ON e.id=g.employee_id WHERE g.id` },
  overtimeDays: { sql: `SELECT o.id k,${join("e.employee_no", "e.name", "replace(o.work_date,'-','/')")} n FROM hr_overtime_days o JOIN hr_employees e ON e.id=o.employee_id WHERE o.id` },
  bonuses: { sql: `SELECT id k,${join("category", "replace(pay_date,'-','/')")} n FROM hr_bonus_batches WHERE id` },
  proposals: { sql: "SELECT id k,title n FROM hr_legal_change_proposals WHERE id" },
  notices: { sql: "SELECT id k,title n FROM hub_notices WHERE id", text: true },
  bots: { sql: "SELECT code k,label n FROM bot_profiles WHERE code", text: true },
  drafts: { sql: "SELECT id k,title n FROM bot_drafts WHERE id" },
  customerCategories: { sql: "SELECT id k,name n FROM customer_categories WHERE id" },
  customerStatuses: { sql: "SELECT id k,name n FROM customer_statuses WHERE id" },
  itemCategories: { sql: "SELECT id k,name n FROM item_categories WHERE id" },
  departments: { sql: "SELECT id k,name n FROM departments WHERE id" },
  tags: { sql: "SELECT id k,name n FROM app_tags WHERE id" },
  logCategories: { sql: "SELECT id k,name n FROM work_log_categories WHERE id" },
  logTypes: { sql: "SELECT id k,name n FROM work_log_types WHERE id" },
  logPlatforms: { sql: "SELECT id k,name n FROM work_log_platforms WHERE id" },
  logScoring: { sql: "SELECT r.id k,COALESCE(r.custom_name,c.name) n FROM work_log_scoring_rows r LEFT JOIN work_log_categories c ON c.id=r.work_log_category_id WHERE r.id" },
};

/** entity_type → the group its entity_key belongs to. Types with a composite key are in `subjectParts`. */
const SUBJECTS: Record<string, string> = {
  item: "items", customer: "customers", supplier: "suppliers", customer_visit: "visits", customer_item_quote: "quotes",
  finance_receipt: "receipts", defect: "defects", sales_work_order: "salesOrders", work_log: "workLogs", bom_recipe: "recipes", contractor: "contractors",
  statement: "statements", store_equipment: "equipment", store_maintenance: "maintenance", store_repair: "repairs",
  store_order: "storeOrders", store_blacklist: "blacklist", hr_annual_leave: "annualLeaves", hr_bonus: "bonuses",
  hr_legal_proposal: "proposals", hub_notice: "notices", bot_ingest: "bots", bot_review_push: "bots", bot_draft: "drafts",
  bot_profile: "bots", item_margin_rules: "platforms", module_access_group: "groups", app_tag: "tags",
  customer_category: "customerCategories", customer_status: "customerStatuses", item_category: "itemCategories", department: "departments",
  "setting.customer_category": "customerCategories", "setting.customer_status": "customerStatuses", "setting.item_category": "itemCategories",
  "setting.department": "departments", "setting.item_platform": "platforms",
  work_log_category: "logCategories", work_log_type: "logTypes", work_log_platform: "logPlatforms", work_log_scoring: "logScoring",
  hr_status_change: "hrEmployeeNos", hr_assignment_change: "hrEmployeeNos", hr_salary_record: "hrEmployeeNos",
  hr_bank_account: "hrEmployeeNos", hr_payroll_profile: "hrEmployees", hr_seniority_exclusion: "hrEmployees",
};
const EMPLOYEE_PARTS = new Set(["hr_attendance", "hr_overtime", "hr_payroll", "hr_payroll_legal", "hr_payroll_correction"]);
const month = (value: string | undefined): string => value && /^\d{4}-\d{2}(-\d{2})?$/.test(value) ? value.replaceAll("-", "/") : "";

/** What a record is about: references to look up, or text that is already readable. */
function subjectParts(event: AuditEventRecord): (Ref | string)[] {
  const key = event.entityKey, [first, second, third] = key.split("|");
  if (event.entityType === "ordering") return [{ group: event.action.startsWith("ordering.source_") ? "sources" : "orderings", id: key }];
  if (event.entityType === "hr_employee") return [{ group: event.after && "rosterSort" in event.after ? "hrEmployees" : "hrEmployeeNos", id: key }];
  if (event.entityType === "hr_leave") return [{ group: /^\d+$/.test(key) ? "leaveRecords" : "leaveBatches", id: key }];
  if (event.entityType === "hr_leave_attachment") return [{ group: "leaveBatches", id: key }];
  // The key is the employee when granted, the grant or the overtime day afterwards.
  if (event.entityType === "hr_comp_time") return [{ group: event.action === "hr_comp_time.granted" ? "hrEmployees"
    : event.action === "hr_comp_time.settled" || event.after?.kind === "overtime" ? "overtimeDays" : "compGrants", id: key }];
  if (event.entityType === "hr_payroll" && !second) return [{ group: "payrollRuns", id: key }];
  if (event.entityType === "hr_payroll_review") return [{ group: "payrollRuns", id: first }, month(second)];
  if (EMPLOYEE_PARTS.has(event.entityType)) return [{ group: "hrEmployees", id: first }, month(second) || month(third)];
  if (event.entityType === "hr_attendance_grant") return [{ group: "employees", id: first }, { group: "stores", id: second ?? "" }];
  if (event.entityType === "hr_roster" || event.entityType === "hr_month_close") return [{ group: "stores", id: first }, month(second)];
  if (event.entityType === "hr_payroll_transfer") return [month(key)];
  if (event.entityType === "contractor_price") {
    const [contractor, item] = key.split(":");
    return [{ group: "contractors", id: contractor }, { group: "items", id: item ?? "" }];
  }
  if (event.entityType === "module_access") return [{ group: "identities", id: key.split(":")[0] }];
  if (event.entityType === "setting" && key.startsWith("worklog-scoring-")) return [{ group: "employees", id: key.slice(16) }];
  if (event.entityType === "stocktake") return ["盤點單 " + key];
  if (event.entityType === "outsourcing_order" || event.entityType === "item_name_tag" || event.entityType === "finance_payable" || event.entityType === "erp_sync_schedule") return [key];
  const group = SUBJECTS[event.entityType];
  return group ? [{ group, id: key }] : [];
}

/** Fields whose value is an id, by the group that names it. */
const VALUE_GROUPS: Record<string, string> = {
  itemId: "items", customerId: "customers", ownerEmployeeId: "employees", operatorEmployeeId: "employees", employeeId: "employees",
  closedBy: "employees", storeId: "stores", store_id: "stores", job_title_id: "jobTitles", typeId: "leaveTypes",
  sourceId: "sources", contractorId: "contractors", groupId: "groups",
};
// The assignment history stores the changed field's name beside its value.
const FIELD_VALUES = ["previous_value", "next_value"];

export async function auditNames(db: D1Database, events: readonly AuditEventRecord[]): Promise<{ subjects: Map<number, string>; names: Names }> {
  const wanted = new Map<string, Set<string>>();
  const want = (group: string, id: unknown) => {
    const source = SOURCES[group], key = typeof id === "number" || typeof id === "string" ? String(id) : "";
    if (!source || !key || (!source.text && !/^\d{1,16}$/.test(key))) return;
    wanted.set(group, (wanted.get(group) ?? new Set()).add(key));
  };
  const parts = new Map(events.map(event => [event.id, subjectParts(event)]));
  for (const event of events) {
    for (const part of parts.get(event.id) ?? []) if (typeof part !== "string") want(part.group, part.id);
    for (const payload of [event.before, event.after, event.metadata]) for (const [key, value] of Object.entries(payload ?? {})) {
      const group = key === "employeeId" && event.entityType.startsWith("hr_") ? "hrEmployees" : VALUE_GROUPS[key];
      if (group) want(group, value);
      const platform = /^網路價\/平台(\d+)$/.exec(key);
      if (platform) want("platforms", platform[1]);
      if (FIELD_VALUES.includes(key) && typeof payload?.field === "string") want(VALUE_GROUPS[payload.field] ?? "", value);
    }
  }
  const groups = [...wanted];
  const names: Names = {};
  if (groups.length) {
    const results = await db.batch<{ k: string | number; n: string | null }>(groups.map(([group, ids]) => {
      const source = SOURCES[group];
      return db.prepare(`${source.sql} IN (SELECT value FROM json_each(?1))${group === "leaveBatches" ? " GROUP BY l.batch_id" : ""}`)
        .bind(JSON.stringify([...ids].map(id => source.text ? id : Number(id))));
    }));
    groups.forEach(([group], index) => {
      names[group] = Object.fromEntries((results[index].results ?? []).filter(row => row.n).map(row => [String(row.k), String(row.n)]));
    });
  }
  const subjects = new Map<number, string>();
  for (const event of events) {
    const text = (parts.get(event.id) ?? []).map(part => typeof part === "string" ? part : names[part.group]?.[part.id] ?? "");
    // Without the name itself, a bare month or date would only mislead.
    if (text[0]) subjects.set(event.id, text.filter(Boolean).join(" "));
  }
  return { subjects, names };
}
