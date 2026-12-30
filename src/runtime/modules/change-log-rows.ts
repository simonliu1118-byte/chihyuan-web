import type { AuditEvent } from "../api/settings-audit-client";
import { actionLabel, auditChanges, auditSentence, entityLabel, recordName, type FieldLookup } from "./change-log-labels";

/** 異動紀錄清單的一列（使用者 2026-12-30）：模組、動作、對象各一欄，變更內容直接寫「欄位 舊 → 新」。 */
export interface ChangePart { label: string; before?: string; after?: string }
export interface ChangeRow { id: number; at: string; event: AuditEvent; module: string; action: string; target: string; parts: ChangePart[] }

/** 模組名稱與它的資料種類；`strip` 是動作文字裡不用重複的字（模組欄已經寫了）。 */
export const CHANGE_LOG_MODULES: readonly { key: string; label: string; types: readonly string[]; strip?: RegExp; superAdmin?: boolean }[] = [
  { key: "customer", label: "客戶", types: ["customer", "customer_visit", "customer_item_quote", "customer_frequent_item"], strip: /客戶/ },
  { key: "supplier", label: "供應商", types: ["supplier"], strip: /供應商/ },
  { key: "item", label: "商品", types: ["item", "item_name_tag", "item_margin_rules"], strip: /商品/ },
  { key: "defect", label: "瑕疵", types: ["defect"], strip: /瑕疵/ },
  { key: "sales", label: "銷售工單", types: ["sales_work_order"], strip: /銷售工單/ },
  { key: "ordering", label: "叫貨", types: ["ordering"], strip: /叫貨單|叫貨/ },
  { key: "store_order", label: "門市訂購", types: ["store_order", "store_blacklist"], strip: /門市訂購/ },
  { key: "stocktake", label: "庫存盤點", types: ["stocktake", "stocktake_sync", "stocktake_record"] },
  { key: "repair", label: "售後維修", types: ["store_repair"] },
  { key: "equipment", label: "出機維護", types: ["store_equipment", "store_maintenance", "store_monthly_row"] },
  { key: "outsourcing", label: "委外/代工", types: ["outsourcing_order", "outsourcing", "statement", "contractor", "contractor_price", "bom_recipe"], strip: /代工單(?!價)/ },
  { key: "finance", label: "財務", types: ["finance_receipt", "finance_payable"] },
  { key: "worklog", label: "工作日誌", types: ["work_log"], strip: /工作日誌/ },
  { key: "hr", label: "人事", superAdmin: true, types: ["hr_employee", "hr_leave", "hr_leave_attachment", "hr_annual_leave", "hr_overtime", "hr_comp_time", "hr_roster", "hr_month_close", "hr_attendance",
    "hr_attendance_grant", "hr_status_change", "hr_assignment_change", "hr_seniority_exclusion", "hr_setting", "hr_legal_proposal"] },
  { key: "payroll", label: "薪資", superAdmin: true, types: ["hr_salary_record", "hr_bank_account", "hr_payroll", "hr_payroll_transfer", "hr_payroll_rule", "hr_payroll_profile", "hr_payroll_legal", "hr_payroll_correction", "hr_payroll_review", "hr_bonus"] },
  { key: "bot", label: "BOT", types: ["bot_draft", "bot_profile", "bot_ingest", "bot_review_push"] },
  { key: "settings", label: "設定", types: ["setting", "customer_category", "customer_status", "department", "item_category", "setting.customer_category", "setting.customer_status", "setting.department", "setting.item_category",
    "setting.item_platform", "item_category_group", "erp_salesperson_code", "finance_setting", "sales_order_setting", "work_log_category", "work_log_type", "work_log_platform", "work_log_scoring", "work_log_scoring_row", "work_log_scoring_config",
    "store_monthly_settings", "store_repair_print_settings"] },
  { key: "access", label: "使用權", types: ["module_access", "module_access_group", "application_order", "app_tag"], strip: /使用權/ },
  { key: "erp", label: "ERP 連線", types: ["erp_sync_schedule", "erp_item_agent", "erp_agent_control"] },
  { key: "erp_query", label: "ERP 查詢", superAdmin: true, types: ["erp_item_query"] },
  { key: "notice", label: "通知", types: ["hub_notice"] },
  { key: "backup", label: "備份", types: ["backup"] },
];
const byType = new Map(CHANGE_LOG_MODULES.flatMap(row => row.types.map(type => [type, row] as const)));
const shortAction = (event: AuditEvent) => {
  const full = actionLabel(event.action, event.entityType), strip = byType.get(event.entityType)?.strip;
  const short = strip ? full.replace(strip, "").trim() : full;
  return short.length > 1 ? short : full;
};
const NOTHING = new Set(["—", "0", "否", "共 0 筆"]);

/** 有改前改後的寫「舊 → 新」；新增、刪除或只記了一邊的，寫有填的欄位。 */
export function changeParts(event: AuditEvent, lookups: FieldLookup): ChangePart[] {
  if (event.entityType === "erp_item_query") return [{ label: auditSentence(event, lookups) }];
  const summary = [event.after, event.metadata].map(row => row?.summary).find(text => typeof text === "string" && text.trim());
  // 叫貨單的修改存成一段文字（「品名：數量 10 → 12；…」），一項一個。
  if (typeof summary === "string" && event.entityType === "ordering") return summary.split("；").map(text => text.trim()).filter(Boolean).map(label => ({ label }));
  return auditChanges(event, lookups).flatMap((row): ChangePart[] => {
    if (row.before === row.after) return [{ label: row.label, after: row.after === "資料內容" ? "已修改" : row.after }];
    if (event.before || row.key === "status" || event.action === "item.photos_changed" && row.before !== "—") {
      if (!event.after && row.after === "—") return NOTHING.has(row.before) ? [] : [{ label: row.label, after: row.before }];
      return [{ label: row.label, before: row.before, after: row.after }];
    }
    return NOTHING.has(row.after) ? [] : [{ label: row.label, after: row.after }];
  });
}
const MERGE_MS = 60000;
/** 同一個人對同一筆資料連續做同一種動作，一分鐘內的合成一列；同一欄位改了幾次就從最早的舊值寫到最後的新值。 */
export function changeRows(events: readonly AuditEvent[], lookups: FieldLookup): ChangeRow[] {
  const rows: ChangeRow[] = [], open = new Map<string, { row: ChangeRow; earliest: number }>();
  for (const event of events) {
    const at = Date.parse(event.occurredAt), name = recordName(event), parts = changeParts(event, lookups);
    const key = [event.actorEmployeeId, event.entityType, event.entityType === "module_access" ? event.entityKey.split(":")[0] : event.entityKey, event.action].join("\n");
    const group = event.actorEmployeeId === null || event.entityType === "erp_item_query" ? undefined : open.get(key);
    if (group && group.earliest - at <= MERGE_MS) {
      // 清單新的在前，所以這一筆比較早：舊值用它的，新值留已經有的。
      const older = parts.map(part => ({ ...part }));
      for (const part of group.row.parts) {
        const same = part.after === undefined ? undefined : older.find(old => old.label === part.label && old.after !== undefined && (old.before === undefined) === (part.before === undefined));
        if (same) same.after = part.after; else older.push(part);
      }
      group.row.parts = older.filter(part => part.before === undefined || part.before !== part.after);
      group.earliest = at;
      continue;
    }
    const row = { id: event.id, at: event.occurredAt, event, module: byType.get(event.entityType)?.label ?? (event.entityType.startsWith("hr_") ? "人事" : entityLabel(event.entityType)),
      action: event.entityType === "erp_item_query" ? "查詢" : shortAction(event), target: name === entityLabel(event.entityType) ? "—" : name, parts };
    rows.push(row); open.set(key, { row, earliest: at });
  }
  return rows;
}
