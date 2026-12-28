import { apiRequest } from "../api/client";

export type WorkspaceRole = "SUPER_ADMIN" | "ADMIN" | "USER";

export interface IdentityEmployeeRow {
  employee_id: string;
  employee_no: string;
  name: string;
  email_normalized: string;
  email_verified_at: string | null;
  enabled: number;
  role_key: "USER" | "ADMIN";
  workspace_role: WorkspaceRole;
  identity_admin: number;
  activated_at: string | null;
  credential_present: number;
  revision: number;
}

export interface IdentityApplicationRow {
  application_id: string;
  display_name: string;
  application_status: string;
  enabled: number;
  core_access_locked: number;
  /** Registered single sign-on return URL (AUTH_CONTRACT §13.1); null or absent when not registered. */
  sso_return_url?: string | null;
  /** Display-only Chinese name (contract 1.3.0); null or absent when not set. */
  display_name_zh?: string | null;
}

export interface IdentityDirectAccessRow {
  employee_id: string;
  application_id: string;
  enabled: number;
}

export interface IdentityAdminSnapshot {
  testingAccountDeletionAllowed?: boolean;
  workspaceId: string;
  actor: {
    employeeId: string;
    workspaceRole: WorkspaceRole;
    isIdentityAdmin: boolean;
  };
  employees: IdentityEmployeeRow[];
  applications: IdentityApplicationRow[];
  directAccess: IdentityDirectAccessRow[];
}

export interface HighestAuthorityView {
  authority: {
    workspaceId: string;
    superAdminEmployeeId: string;
    recoveryEmail: string | null;
    recoveryEmailVerified: boolean;
    workspaceRevision: number;
  };
}

export interface SecurityPolicy {
  otpResendCooldownSeconds: number;
  otpMaxAttempts: number;
  otpMaxSentPerEmailPurposeHour: number;
  emailDailyLimit: number;
  revision: number;
}

export interface SecurityPolicyView {
  policy: SecurityPolicy;
  systemEmailDailyCeiling: number;
}

export interface OtpIssueView {
  challengeId: string;
  expiresAt: string;
  resendAfter: string;
}

export interface DeliveryView extends Partial<OtpIssueView> {
  sent: boolean;
  errorCode?: string;
}

export function loadIdentityAdminSnapshot(): Promise<IdentityAdminSnapshot> {
  return apiRequest<IdentityAdminSnapshot>("/api/identity/admin/snapshot", { method: "GET" });
}

export interface AccountLogPerson { employeeNo: string | null; displayName: string | null }
export interface AccountLogEvent {
  eventId: string; eventType: string; occurredAt: string;
  actor: AccountLogPerson | null; target: AccountLogPerson | null;
  application: { displayName: string; displayNameZh: string | null } | null;
  detail: {
    changes?: { employeeNo?: [string, string]; displayName?: [string, string]; roleKey?: [string, string]; enabled?: [boolean, boolean] };
    emailChanged?: boolean; enabled?: boolean; previousEnabled?: boolean; roleKey?: string;
  };
}
/** 帳號紀錄（CYID contract 1.7.0 §17.3）；只有超級管理員讀得到。 */
export function loadAccountLog(query: Record<string, string>) {
  return apiRequest<{ events: AccountLogEvent[]; nextCursor: string | null }>(
    "/api/identity/admin/account-log?" + new URLSearchParams(query), { method: "GET" });
}

export function registerWorkspaceApplication(input: { applicationId: string; displayName: string; ssoReturnUrl?: string | null; displayNameZh?: string | null }) {
  return apiRequest<{ workspaceId: string; application: { applicationId: string; displayName: string; displayNameZh?: string | null; enabled: boolean } }>(
    "/api/identity/admin/applications", { method: "POST", json: input },
  );
}

export function loadApplicationOrder(): Promise<{ order: string[] }> {
  return apiRequest<{ order: string[] }>("/api/identity/admin/application-order", { method: "GET" });
}

export function saveApplicationOrder(order: readonly string[]): Promise<{ order: string[] }> {
  return apiRequest<{ order: string[] }>("/api/identity/admin/application-order", { method: "PUT", json: { order } });
}

export function loadHighestAuthority(): Promise<HighestAuthorityView> {
  return apiRequest<HighestAuthorityView>("/api/identity/admin/authority", { method: "GET" });
}

export function startHighestAuthorityTransfer(targetEmployeeId: string, currentPassword: string): Promise<{ transfer: OtpIssueView & { targetEmployeeId: string } }> {
  return apiRequest<{ transfer: OtpIssueView & { targetEmployeeId: string } }>("/api/identity/admin/authority-transfer/start", {
    method: "POST",
    json: { targetEmployeeId, currentPassword },
  });
}

export function confirmHighestAuthorityTransfer(targetEmployeeId: string, challengeId: string, code: string) {
  return apiRequest<{ transferred: boolean; previousAuthoritySessionsRevoked: boolean }>("/api/identity/admin/authority-transfer/confirm", {
    method: "POST",
    json: { targetEmployeeId, challengeId, code },
  });
}

export function createIdentityEmployee(input: {
  employeeNo: string;
  displayName: string;
  email: string;
  roleKey: "USER" | "ADMIN";
}) {
  return apiRequest<{ employee: unknown; emailVerificationDelivery: DeliveryView }>("/api/identity/admin/employees", {
    method: "POST",
    json: input,
  });
}

export function updateIdentityEmployee(employeeId: string, input: {
  employeeNo?: string;
  displayName?: string;
  email?: string;
  enabled?: boolean;
  roleKey?: "USER" | "ADMIN";
  revision: number;
}) {
  return apiRequest<{ employee: unknown; emailVerificationDelivery?: DeliveryView }>(`/api/identity/admin/employees/${encodeURIComponent(employeeId)}`, {
    method: "PATCH",
    json: input,
  });
}

export async function deleteIdentityEmployee(employeeId: string) {
  const result = await apiRequest<{ deleted: boolean; employeeId: string; employeeNo: string }>(
    `/api/identity/admin/employees/${encodeURIComponent(employeeId)}`,
    { method: "DELETE" },
  );
  if (result.deleted !== true || result.employeeId !== employeeId) throw new Error("刪除結果未確認，請重新整理帳號清單後再檢查。");
  return result;
}

export function resendEmployeeEmailVerification(employeeId: string) {
  return apiRequest<{ emailVerificationDelivery: DeliveryView }>(
    `/api/identity/admin/employees/${encodeURIComponent(employeeId)}/email-verification/resend-initial`,
    { method: "POST", json: {} },
  );
}

export function setEmployeeIdentityAdmin(employeeId: string, enabled: boolean) {
  return apiRequest<{ employee: unknown; sessionsRevoked: boolean }>(
    `/api/identity/admin/employees/${encodeURIComponent(employeeId)}/identity-admin`,
    { method: "PUT", json: { enabled } },
  );
}

export function setEmployeeApplicationAccess(employeeId: string, applicationId: string, enabled: boolean) {
  return apiRequest<{ access: unknown; affectedApplicationSessionsRevoked?: boolean }>(
    `/api/identity/admin/employees/${encodeURIComponent(employeeId)}/applications/${encodeURIComponent(applicationId)}`,
    { method: "PUT", json: { enabled } },
  );
}

export function forceEmployeeEmailRecovery(employeeId: string, email: string) {
  return apiRequest<{
    recovered: boolean;
    employee: unknown;
    verificationDelivery: DeliveryView;
    sessionsRevoked: boolean;
  }>(`/api/identity/admin/employees/${encodeURIComponent(employeeId)}/email-recovery`, {
    method: "POST",
    json: { email },
  });
}

export function resendActivatedEmailVerification(employeeId: string) {
  return apiRequest<{ verificationDelivery: DeliveryView }>(
    `/api/identity/admin/employees/${encodeURIComponent(employeeId)}/email-verification/resend`,
    { method: "POST", json: {} },
  );
}

export function loadSecurityPolicy(): Promise<SecurityPolicyView> {
  return apiRequest<SecurityPolicyView>("/api/identity/admin/security-policy", { method: "GET" });
}

export function updateSecurityPolicy(input: Omit<SecurityPolicy, "revision">): Promise<{ policy: SecurityPolicy }> {
  return apiRequest<{ policy: SecurityPolicy }>("/api/identity/admin/security-policy", { method: "PUT", json: input });
}

export function changeOwnPassword(currentPassword: string, newPassword: string) {
  return apiRequest<{ changed: boolean; sessionsRevoked: boolean }>("/api/identity/password/change", {
    method: "POST",
    json: { currentPassword, newPassword },
  });
}

export function startOwnEmailChange(currentPassword: string, email: string): Promise<{ verification: OtpIssueView }> {
  return apiRequest<{ verification: OtpIssueView }>("/api/identity/email-change/start", {
    method: "POST",
    json: { currentPassword, email },
  });
}

export function startCurrentEmailVerification(): Promise<{ verification: OtpIssueView; reused: boolean }> {
  return apiRequest<{ verification: OtpIssueView; reused: boolean }>("/api/identity/email-verification/start-current", {
    method: "POST",
    json: {},
  });
}

export function confirmOwnEmailChange(challengeId: string, code: string) {
  return apiRequest<{ verified: boolean; email: string; sessionRevoked: boolean }>("/api/identity/email-change/confirm", {
    method: "POST",
    json: { challengeId, code },
  });
}

export function startPasswordRecovery(employeeNo: string): Promise<{ recovery: OtpIssueView; message: string }> {
  return apiRequest<{ recovery: OtpIssueView; message: string }>("/api/identity/password-recovery/start", {
    method: "POST",
    json: { employeeNo },
  });
}

export function confirmPasswordRecovery(employeeNo: string, challengeId: string, code: string, newPassword: string) {
  return apiRequest<{ reset: boolean; sessionsRevoked: boolean }>("/api/identity/password-recovery/confirm", {
    method: "POST",
    json: { employeeNo, challengeId, code, newPassword },
  });
}

