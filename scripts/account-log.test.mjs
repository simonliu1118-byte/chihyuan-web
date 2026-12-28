import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transform } from "esbuild";

const { code } = await transform(readFileSync("src/runtime/modules/account-log.ts", "utf8"), { loader: "ts", format: "esm" });
const { accountAction, accountActor, accountContent, accountTarget } = await import("data:text/javascript," + encodeURIComponent(code));
const actor = { employeeNo: "3001", displayName: "測試甲" }, target = { employeeNo: "3019", displayName: "測試乙" };
const event = (eventType, detail = {}, more = {}) => ({ eventId: "audit_1", eventType, occurredAt: "2026-12-28T00:00:00.000Z", actor, target, application: null, detail, ...more });

test("account events read in Chinese with before and after", () => {
  const read = e => [accountAction(e), accountContent(e)];
  assert.deepEqual(read(event("employee_updated", { changes: { employeeNo: ["3018", "3019"], roleKey: ["USER", "ADMIN"] }, emailChanged: true })),
    ["修改員工", "員工編號：3018 → 3019、角色：一般使用者 → 管理員、Email：已變更"]);
  assert.deepEqual(read(event("employee_status_updated", { changes: { enabled: [true, false] } })), ["停用帳號", "狀態：啟用 → 停用"]);
  assert.deepEqual(read(event("employee_application_access_updated", { enabled: true, previousEnabled: false }, { application: { displayName: "CYInvoice", displayNameZh: "發票系統" } })),
    ["修改 App 權限", "發票系統：不可使用 → 可使用"]);
  assert.deepEqual(read(event("employee_identity_admin_updated", { enabled: false, previousEnabled: true })), ["撤銷帳號管理員", "—"]);
  assert.deepEqual(read(event("employee_pending_activation_deleted", { roleKey: "USER" })), ["刪除員工", "角色：一般使用者"]);
  assert.equal(accountContent(event("workspace_super_admin_transferred")), "超級管理員：3001 測試甲 → 3019 測試乙");
  assert.deepEqual(read(event("something_new")), ["其他帳號異動", "—"]);
});

test("a person acting on their own account is the actor; nobody at all is the system", () => {
  assert.equal(accountActor(event("employee_password_recovered", {}, { actor: null })), "3019 測試乙");
  assert.equal(accountActor(event("employee_updated", {}, { actor: null })), "系統");
  assert.equal(accountTarget(event("identity_security_policy_updated", {}, { target: null })), "—");
});

test("the account tab is Super Admin only and uses the shared list tools", () => {
  const page = readFileSync("src/runtime/modules/AuditOperationalPage.tsx", "utf8"), list = readFileSync("src/runtime/modules/AccountLogList.tsx", "utf8");
  assert.match(page, /if\(role!=="SUPER_ADMIN"\)return <ChangeLogList role=\{role\}\/>;/);
  for (const part of [/<ListTools wide/, /<FilterMenu [\s\S]*period=/, /<CycleButton /, /<CompactTable /, /formatDateTimeSeconds/]) assert.match(list, part);
  assert.match(readFileSync("worker/http/identity-management-routes.ts", "utf8"), /"\/v1\/admin\/identity\/account-log" \+ new URL\(request\.url\)\.search/);
});
