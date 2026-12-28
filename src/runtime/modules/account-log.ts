import type { AccountLogEvent } from "../../identity/identity-client";

/** 帳號紀錄可篩選的動作；值是 CYID 接口的動作代碼。 */
export const ACCOUNT_ACTIONS = [
  { value: "created", label: "新增員工" },
  { value: "updated", label: "修改員工" },
  { value: "status", label: "停用／啟用帳號" },
  { value: "deleted", label: "刪除員工" },
  { value: "application_access", label: "App 權限" },
  { value: "identity_admin", label: "帳號管理員" },
  { value: "super_admin", label: "轉移超級管理員" },
] as const;

const eventNames: Record<string, string> = {
  employee_created_pending_activation: "新增員工",
  employee_updated: "修改員工",
  employee_email_recovery_forced: "修改員工",
  employee_pending_activation_deleted: "刪除員工",
  employee_application_access_updated: "修改 App 權限",
  workspace_super_admin_transferred: "轉移超級管理員",
  employee_password_changed: "修改密碼",
  employee_password_recovered: "忘記密碼重設",
  employee_email_verified: "完成 Email 驗證",
  employee_activation_completed: "完成首次登入",
  employee_initial_password_verified: "首次登入密碼通過",
  employee_activation_email_sent: "寄出驗證信",
  employee_activation_email_failed: "驗證信寄送失敗",
  employee_activation_email_resent: "重寄驗證信",
  identity_security_policy_updated: "修改安全設定",
  workspace_application_registered: "登記 App",
  application_sso_return_url_updated: "修改 App 登入網址",
  application_zh_name_updated: "修改 App 中文名稱",
  workspace_bootstrap_completed: "啟用帳號中心",
};
/** 本人自己做的動作；紀錄只有對象時，操作人就是對象。 */
const ownEvents = new Set(["employee_password_changed", "employee_password_recovered", "employee_email_verified",
  "employee_activation_completed", "employee_initial_password_verified"]);

const roleNames: Record<string, string> = { ADMIN: "管理員", USER: "一般使用者" };
const role = (value: unknown) => roleNames[String(value)] ?? "—";
const status = (value: unknown) => value ? "啟用" : "停用";
const usable = (value: unknown) => value ? "可使用" : "不可使用";
const person = (value: AccountLogEvent["actor"]) => [value?.employeeNo, value?.displayName].filter(Boolean).join(" ");

export function accountAction(event: AccountLogEvent): string {
  if (event.eventType === "employee_status_updated") return event.detail.changes?.enabled?.[1] ? "啟用帳號" : "停用帳號";
  if (event.eventType === "employee_identity_admin_updated") return event.detail.enabled ? "設為帳號管理員" : "撤銷帳號管理員";
  return eventNames[event.eventType] ?? "其他帳號異動";
}
export const accountTarget = (event: AccountLogEvent): string => person(event.target) || "—";
export const accountActor = (event: AccountLogEvent): string =>
  person(event.actor) || (ownEvents.has(event.eventType) && person(event.target)) || "系統";

/** 改前 → 改後；沒有可說的內容時是「—」。 */
export function accountContent(event: AccountLogEvent): string {
  const { detail, eventType } = event, parts: string[] = [], changes = detail.changes ?? {};
  const change = (label: string, pair: readonly unknown[] | undefined, show: (value: unknown) => string = String) => {
    if (pair) parts.push(`${label}：${show(pair[0])} → ${show(pair[1])}`);
  };
  change("員工編號", changes.employeeNo); change("姓名", changes.displayName);
  change("角色", changes.roleKey, role); change("狀態", changes.enabled, status);
  if (detail.emailChanged) parts.push("Email：已變更");
  else if (eventType === "employee_email_recovery_forced") parts.push("Email：需重新驗證");
  if ((eventType === "employee_created_pending_activation" || eventType === "employee_pending_activation_deleted") && detail.roleKey)
    parts.push("角色：" + role(detail.roleKey));
  if (event.application) {
    const name = event.application.displayNameZh || event.application.displayName;
    parts.push(eventType !== "employee_application_access_updated" ? name
      : `${name}：${detail.previousEnabled === undefined ? "" : usable(detail.previousEnabled) + " → "}${usable(detail.enabled)}`);
  }
  if (eventType === "workspace_super_admin_transferred") parts.push(`超級管理員：${accountActor(event)} → ${accountTarget(event)}`);
  return parts.join("、") || "—";
}
