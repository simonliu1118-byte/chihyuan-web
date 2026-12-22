import {acceptHrPayroll} from './hr-payroll-acceptance';
import { acceptSalesOrderStaleAudit } from "./sales-order-stale-acceptance";
import {acceptEquipmentMaintenance} from './equipment-acceptance';
import { acceptCustomerQuoteStaleMutation } from "./customer-quote-stale-acceptance";
import { acceptBusinessHttpAuthority } from "./business-http-acceptance";
import { acceptModuleAccessGroups } from "./module-access-group-acceptance";
import { acceptProgramCatalog } from "./program-catalog-acceptance";
import { acceptHrPhase1 } from "./hr-phase1-acceptance";
import { acceptHrPhase2a } from "./hr-phase2a-acceptance";
import { acceptHrPhase2b } from "./hr-phase2b-acceptance";
import { acceptRetiredIdentitySource, acceptRetiredIdentityRestore } from "./retired-identity-acceptance";
import { acceptDefectStaleAudit } from "./defect-stale-acceptance";
import { handleBackupRoute } from "../http/backup-routes";
import { acceptIsolatedRecovery } from "./isolated-recovery-acceptance";
import { acceptTieredBackup } from "./tiered-backup-acceptance";
import { acceptPortableRecovery } from "./portable-recovery-acceptance";
import { parseScaled4 } from "../../shared/fixed-point";
import { AuditService } from "../audit/audit-service";
import { CustomerService } from "../customer/customer-service";
import { ensureAppMemberProjection, resolveAppMember } from "../auth/app-access";
import { ItemService } from "../item/item-service";
import { CustomerRepository } from "../customer/customer-repository";
import { convertScaled4Exact, scaled4ProductToMoney2Exact } from "../../shared/unit-conversion";
import { OutsourcingFlowService } from "../outsourcing/flow-service";
import { BusinessLookupService } from "../reference/business-lookup-service";
import { handleSettingsAuditRoute } from "../http/settings-audit-routes";
import { WorkLogRepository } from "../worklog/work-log-repository";
import { WorkLogPersistence } from "../worklog/work-log-persistence";
import { normalizeReviewWorkLogRequest } from "../worklog/work-log-validation";
import { WorkLogService } from "../worklog/work-log-service";

interface Env {
  DB: D1Database;
  RESTORE_DB: D1Database;
  REHEARSAL_DB: D1Database;
  BACKUP_R2: R2Bucket;
  HR_FILES?: R2Bucket;
  ITEM_FILES?: R2Bucket;
}

interface AcceptanceChecks {
  equipmentMaintenance: boolean;
  portableBackupRecovery: boolean;
  tieredBackup: boolean;
  isolatedRecovery: boolean;
  customerBatchCreate: boolean;
  optimisticRevision: boolean;
  batchRollback: boolean;
  auditAtomicBatch: boolean;
  fixedPointIntegers: boolean;
  foreignKeys: boolean;
  defectInvalidationMigration: boolean;
  itemConversionExact: boolean;
  outsourcingReversalStock: boolean;
  workLogReviewLifecycle: boolean;
  settingsAuditHttpAuthority: boolean;
  businessHttpAuthority: boolean;
  moduleAccessGroups: boolean;
  retiredEntityIds: boolean;
  programCatalog: boolean;
  hrPhase1: boolean;
  hrPhase2a: boolean;
  hrPhase2b: boolean;
  hrPayroll: boolean;
}

function assertAcceptance(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(code);
}

function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error == null || !("code" in error)) return null;
  return String((error as { code?: unknown }).code ?? "");
}

async function stockBalance(db: D1Database, contractorId: number, itemId: number): Promise<number> {
  const row = await db.prepare(`
    SELECT COALESCE(SUM(quantity_delta), 0) AS balance
      FROM contractor_stock_movements
     WHERE contractor_id = ?1 AND item_id = ?2
  `).bind(contractorId, itemId).first<{ balance: number }>();
  return Number(row?.balance ?? 0);
}

async function acceptSettingsAuditHttp(db: D1Database): Promise<void> {
  let role: "USER" | "ADMIN" | "SUPER_ADMIN" = "USER";
  let validSession = true;
  const env = { DB: db, IDENTITY_APPLICATION_ID: "APP_TEST", IDENTITY_WORKSPACE_ID: "workspace-test",
    IDENTITY: { async fetch() {
      if (!validSession) return Response.json({ error: { code: "SESSION_INVALID" } }, { status: 401 });
      return Response.json({ ok: true, principal: {
        workspaceId: "workspace-test", employeeId: "settings-acceptance", employeeNo: "0098", displayName: "Settings Acceptance",
        workspaceRole: role, isIdentityAdmin: role === "ADMIN", emailVerified: true, isWorkspaceSuperAdmin: role === "SUPER_ADMIN", credentialVersion: 1, employeeRevision: 1,
      }, session: { expiresAt: "2999-01-01T00:00:00.000Z" } });
    } } as unknown as Fetcher,
  };
  async function call(path: string, method = "GET", body?: unknown): Promise<Response> {
    const response = await handleSettingsAuditRoute(new Request("https://acceptance.test" + path, {
      method, headers: { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64), "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), env, "accept-settings-http");
    assertAcceptance(response, "ACCEPT_SETTINGS_ROUTE_MISSING");
    return response;
  }
  assertAcceptance((await call("/api/admin/settings")).status === 403, "ACCEPT_SETTINGS_USER_ACCESS");
  assertAcceptance((await call("/api/admin/audit")).status === 403, "ACCEPT_AUDIT_USER_ACCESS");
  async function backupCall(method = "POST"): Promise<Response> {
    const response = await handleBackupRoute(new Request("https://acceptance.test/api/admin/backups", {
      method, headers: { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64) },
      ...(method === "POST" ? { body: JSON.stringify({ role: "SUPER_ADMIN", workspaceScope: "spoof", actorMemberId: 1 }) } : {}),
    }), env, "accept-backup-http");
    assertAcceptance(response, "ACCEPT_BACKUP_ROUTE_MISSING"); return response;
  }
  assertAcceptance((await backupCall()).status === 403, "ACCEPT_BACKUP_USER_ACCESS");
  role = "ADMIN";
  assertAcceptance((await backupCall()).status === 403, "ACCEPT_BACKUP_ADMIN_OR_SPOOF_ACCESS");
  assertAcceptance((await backupCall("GET")).status === 403, "ACCEPT_BACKUP_ADMIN_HISTORY_ACCESS");
  validSession = false;
  assertAcceptance((await backupCall()).status === 401, "ACCEPT_BACKUP_INVALID_SESSION");
  assertAcceptance((await call("/api/admin/settings")).status === 401, "ACCEPT_SETTINGS_INVALID_SESSION");
  validSession = true;
  assertAcceptance((await call("/api/admin/settings")).status === 200, "ACCEPT_SETTINGS_ADMIN_READ");
  const input = { code: "ACCEPT_SETTINGS_HTTP", name: "Settings HTTP", role: "SUPER_ADMIN", actorMemberId: 1 };
  assertAcceptance((await call("/api/admin/settings/lookups/department", "POST", input)).status === 403, "ACCEPT_SETTINGS_SPOOFED_AUTHORITY");
  role = "SUPER_ADMIN";
  assertAcceptance((await backupCall()).status === 503, "ACCEPT_BACKUP_MISSING_CONFIG");
  const backupHistory = await backupCall("GET");
  const backupEnvelope = await backupHistory.json() as { data: { configured: boolean; sets: unknown[] } };
  assertAcceptance(backupHistory.status === 200 && backupEnvelope.data.configured === false && Array.isArray(backupEnvelope.data.sets), "ACCEPT_BACKUP_UNCONFIGURED_HISTORY");
  assertAcceptance((await call("/api/admin/settings/lookups/department", "POST", input)).status === 200, "ACCEPT_SETTINGS_CREATE");
  const snapshot = await (await call("/api/admin/settings")).json() as { data: { departments: { id: number; code: string; updatedAt: string }[] } };
  const row = snapshot.data.departments.find(value => value.code === input.code);
  assertAcceptance(row, "ACCEPT_SETTINGS_PERSISTENCE");
  const patch = { name: "Updated HTTP", sortOrder: 1, isActive: true, expectedUpdatedAt: "1999-01-01T00:00:00.000Z" };
  assertAcceptance((await call(`/api/admin/settings/lookups/department/${row.id}`, "PATCH", patch)).status === 409, "ACCEPT_SETTINGS_STALE_UPDATE");
  assertAcceptance((await call(`/api/admin/settings/lookups/department/${row.id}`, "PATCH", { ...patch, expectedUpdatedAt: row.updatedAt })).status === 200, "ACCEPT_SETTINGS_UPDATE");
  await db.prepare("CREATE TRIGGER acceptance_settings_audit_failure BEFORE INSERT ON audit_events WHEN NEW.entity_key='ACCEPT_SETTINGS_ROLLBACK' BEGIN SELECT RAISE(ABORT,'acceptance forced audit failure'); END").run();
  const rolledBack = await call("/api/admin/settings/lookups/department", "POST", { code: "ACCEPT_SETTINGS_ROLLBACK", name: "Must roll back" });
  assertAcceptance(rolledBack.status >= 400, "ACCEPT_SETTINGS_AUDIT_FAILURE_REPORTED");
  const absent = await db.prepare("SELECT COUNT(*) AS count FROM departments WHERE code='ACCEPT_SETTINGS_ROLLBACK'").first<{ count: number }>();
  assertAcceptance(absent?.count === 0, "ACCEPT_SETTINGS_ATOMIC_ROLLBACK");
  await db.prepare("DROP TRIGGER acceptance_settings_audit_failure").run();
  // V0.9.99: statuses get a code from the server, 正常／已歇業 stay pinned, the rest reorder by drag.
  assertAcceptance((await call("/api/admin/settings/lookups/customer_status", "POST", { name: "驗收狀態", light: "PURPLE" })).status === 200, "ACCEPT_STATUS_CREATE_WITHOUT_CODE");
  type StatusRow = { id: number; code: string; name: string; pin?: string; light?: string };
  const statuses = async () => (await (await call("/api/admin/settings")).json() as { data: { customerStatuses: StatusRow[] } }).data.customerStatuses;
  let list = await statuses();
  const added = list.find(value => value.name === "驗收狀態");
  assertAcceptance(added?.code === "S11" && added.light === "PURPLE", "ACCEPT_STATUS_AUTO_CODE");
  assertAcceptance(list[0]?.pin === "TOP" && list[list.length - 1]?.pin === "BOTTOM" && list[list.length - 2]?.id === added?.id, "ACCEPT_STATUS_PINNED_ORDER");
  const movable = list.filter(value => !value.pin).map(value => value.id);
  const reordered = [movable[movable.length - 1]!, ...movable.slice(0, -1)];
  assertAcceptance((await call("/api/admin/settings/lookups/customer_status/order", "PUT", { ids: reordered })).status === 200, "ACCEPT_STATUS_REORDER");
  list = await statuses();
  assertAcceptance(list[0]?.pin === "TOP" && list[1]?.id === added?.id && list[list.length - 1]?.pin === "BOTTOM", "ACCEPT_STATUS_REORDER_PERSISTED");
  assertAcceptance((await call("/api/admin/settings/lookups/customer_status/order", "PUT", { ids: reordered.slice(1) })).status === 409, "ACCEPT_STATUS_REORDER_STALE");
  // V0.9.100: names fit the pill (7), only unused rows delete, pinned statuses never do.
  assertAcceptance((await call("/api/admin/settings/lookups/customer_status", "POST", { name: "一二三四五六七八" })).status === 422, "ACCEPT_STATUS_NAME_LIMIT");
  assertAcceptance((await call(`/api/admin/settings/lookups/customer_status/${list[0]!.id}`, "DELETE")).status === 422, "ACCEPT_STATUS_PINNED_DELETE");
  await db.prepare("INSERT INTO customers(short_name, customer_status_id, created_at, updated_at) VALUES('用狀態', ?1, ?2, ?2)").bind(added!.id, new Date().toISOString()).run();
  const used = (await statuses()).find(value => value.id === added?.id) as StatusRow & { usageCount?: number };
  assertAcceptance(used?.usageCount === 1, "ACCEPT_STATUS_USAGE_COUNT");
  assertAcceptance((await call(`/api/admin/settings/lookups/customer_status/${added!.id}`, "DELETE")).status === 409, "ACCEPT_STATUS_USED_DELETE");
  await db.prepare("DELETE FROM customers WHERE short_name='用狀態'").run();
  assertAcceptance((await call(`/api/admin/settings/lookups/customer_status/${added!.id}`, "DELETE")).status === 200, "ACCEPT_STATUS_UNUSED_DELETE");
  assertAcceptance(!(await statuses()).some(value => value.id === added?.id), "ACCEPT_STATUS_DELETED");
  await db.prepare("INSERT INTO regions(code,name,group_code,sort_order,is_active) VALUES('ACCEPT_REGION_HTTP','Region read model','TEST',0,1)").run();
  const references = await new BusinessLookupService(db).customerLookups({ appMemberId: 1, employeeNo: "T0001", displayName: "Acceptance" });
  assertAcceptance(references.regions.some(value => value.code === "ACCEPT_REGION_HTTP" && value.groupCode === "TEST" && !("updatedAt" in value)), "ACCEPT_REGION_LOOKUP_SCHEMA");
  role = "ADMIN";
  assertAcceptance((await call("/api/admin/settings/worklog-categories", "POST", { code: "ACCEPT_HTTP_LOG", name: "HTTP WorkLog", inputMode: "boolean" })).status === 200, "ACCEPT_SETTINGS_ADMIN_WORKLOG");
  const timeline = new AuditService(db);
  for (const action of ["erp_item_query.created", "erp_item_query.completed", "erp_item_query.failed", "erp_item_query.expired"]) {
    await timeline.record({ entityType: "erp_item_query", entityKey: "accept-query",
      action, metadata: { queryType: "CUSTOMER_NO", code: "AC0016" } });
  }
  await timeline.record({ entityType: "erp_item_agent", entityKey: "primary",
    action: "erp_item_agent.credential_rotated" });
  const erpEvents = async (include = false) => {
    const response = await call("/api/admin/audit?entityTypes=erp_item_query,erp_item_agent&limit=100"
      + (include ? "&includeErpQueries=true" : ""));
    assertAcceptance(response.status === 200, "ACCEPT_AUDIT_ERP_FILTER_REQUEST");
    return (await response.json() as { data: { events: { entityType: string; action: string }[] } }).data.events;
  };
  const defaultErp = await erpEvents();
  assertAcceptance(defaultErp.every(event => event.entityType !== "erp_item_query")
    && defaultErp.some(event => event.entityType === "erp_item_agent"), "ACCEPT_AUDIT_ERP_DEFAULT_HIDDEN_AGENT_VISIBLE");
  const adminErp = await erpEvents(true);
  assertAcceptance(adminErp.every(event => event.entityType !== "erp_item_query"), "ACCEPT_AUDIT_ADMIN_CANNOT_OVERRIDE_ERP");
  role = "SUPER_ADMIN";
  const superErp = await erpEvents(true);
  assertAcceptance(superErp.filter(event => event.entityType === "erp_item_query").length === 3
    && superErp.every(event => event.action !== "erp_item_query.created")
    && superErp.some(event => event.entityType === "erp_item_agent"), "ACCEPT_AUDIT_SUPER_VISIBLE_NO_SUBMISSIONS");
  role = "ADMIN";
  const audit = await (await call("/api/admin/audit?entityType=setting.department&limit=100")).json() as { data: { events: { actorEmployeeId: number }[] } };
  const member = await db.prepare("SELECT id FROM app_members WHERE identity_employee_id = ?1").bind("settings-acceptance").first<{ id: number }>();
  assertAcceptance(audit.data.events.length >= 2 && audit.data.events.every(event => event.actorEmployeeId === member?.id), "ACCEPT_SETTINGS_AUDIT_SERVER_ACTOR");
  assertAcceptance((await call("/api/admin/audit?limit=201")).status === 422, "ACCEPT_AUDIT_LIMIT_VALIDATION");
  assertAcceptance((await call("/api/admin/audit", "POST", {})).status === 405, "ACCEPT_AUDIT_READ_ONLY");
  await db.prepare("UPDATE app_members SET is_active=0 WHERE identity_employee_id=?1").bind("settings-acceptance").run();
  assertAcceptance((await call("/api/admin/settings")).status === 403, "ACCEPT_SETTINGS_INACTIVE_MEMBER");
  role = "SUPER_ADMIN";
  assertAcceptance((await backupCall()).status === 403, "ACCEPT_BACKUP_INACTIVE_MEMBER");
}

async function runAcceptance(db: D1Database, restoreDb: D1Database, bucket: R2Bucket, rehearsalDb: D1Database, hrFiles?: R2Bucket): Promise<AcceptanceChecks> {
  const t0 = "2026-09-28T00:00:00.000Z";
  const t1 = "2026-09-28T00:01:00.000Z";
  const t2 = "2026-09-28T00:02:00.000Z";
  const t3 = "2026-09-28T00:03:00.000Z";
  const t4 = "2026-09-28T00:04:00.000Z";
  const t5 = "2026-09-28T00:05:00.000Z";
  const t6 = "2026-09-28T00:06:00.000Z";
  const t7 = "2026-09-28T00:07:00.000Z";
  const t8 = "2026-09-28T00:08:00.000Z";
  const t9 = "2026-09-28T00:09:00.000Z";

  await db.prepare(`
    INSERT INTO app_members (
      id, identity_employee_id, employee_no, is_active, created_at, updated_at
    ) VALUES (1, 'acceptance-employee-1', 'T0001', 1, ?1, ?1)
  `).bind(t0).run();

  // V0.9.97: full name, category, region and status are required (regions and statuses are seeded by 0047).
  await db.prepare("INSERT OR IGNORE INTO customer_categories(id,code,name,sort_order,is_active,updated_at) VALUES(1,'ACC','驗收分類',0,1,?1)").bind(t0).run();
  const required = { fullName: "D1 驗收客戶", customerCategoryId: 1, regionId: 1, customerStatusId: 1 };
  const customerService = new CustomerService(db);
  const created = await customerService.create(
    {
      customerNo: "ACCEPT001",
      shortName: "D1Accept",
      ...required,
      phones: [{ phoneNumber: "070000000", sortOrder: 0 }],
    },
    { actorMemberId: 1, now: t0 },
  );

  assertAcceptance(created.revision === 1, "ACCEPT_CUSTOMER_CREATE_REVISION");
  // V0.10.4 business profile: saved with the customer, replaced as a whole on update.
  const profiled = await customerService.create({ shortName: "業務資料", ...required,
    profileNotes: [{ category: "EQUIPMENT", content: "電針機", sortOrder: 0 }],
    prospectItems: [{ itemName: "艾灸盒", stage: "RECOMMEND", sortOrder: 0 }] }, { actorMemberId: 1, now: t0 });
  assertAcceptance(profiled.profileNotes.length === 1 && profiled.prospectItems[0]?.itemName === "艾灸盒", "ACCEPT_CUSTOMER_PROFILE_CREATE");
  const reprofiled = await customerService.update(profiled.id, { shortName: "業務資料", ...required, expectedRevision: profiled.revision,
    profileNotes: [{ category: "CAUTION", content: "午休不拜訪", sortOrder: 0 }, { category: "BRAND", content: "用他牌", sortOrder: 1 }] }, { actorMemberId: 1, now: t1 });
  assertAcceptance(reprofiled.profileNotes.map(row => row.category).join() === "CAUTION,BRAND" && reprofiled.prospectItems.length === 0, "ACCEPT_CUSTOMER_PROFILE_REPLACE");
  assertAcceptance(created.phones.length === 1, "ACCEPT_CUSTOMER_CHILD_BATCH");
  const firstPhone = created.phones[0];
  assertAcceptance(firstPhone != null, "ACCEPT_CUSTOMER_PHONE_MISSING");

  const updated = await customerService.update(
    created.id,
    {
      customerNo: created.customerNo,
      shortName: "D1Updated",
      ...required,
      expectedRevision: created.revision,
      phones: [
        {
          id: firstPhone.id,
          phoneNumber: "071111111",
          extension: firstPhone.extension,
          note: firstPhone.note,
          sortOrder: 0,
        },
        { phoneNumber: "072222222", sortOrder: 1 },
      ],
    },
    { actorMemberId: 1, now: t1 },
  );

  assertAcceptance(updated.revision === 2, "ACCEPT_CUSTOMER_UPDATE_REVISION");
  assertAcceptance(updated.phones.length === 2, "ACCEPT_CUSTOMER_UPDATE_CHILD_BATCH");

  let staleRevisionRejected = false;
  try {
    await customerService.update(
      created.id,
      {
        customerNo: created.customerNo,
        shortName: "StaleWrite",
        ...required,
        expectedRevision: 1,
      },
      { actorMemberId: 1, now: t2 },
    );
  } catch (error) {
    staleRevisionRejected = errorCode(error) === "CUSTOMER_REVISION_CONFLICT";
  }
  assertAcceptance(staleRevisionRejected, "ACCEPT_STALE_REVISION_NOT_REJECTED");

  // CYID name projection must hydrate on session read and surface in Customer references.
  const projected = await resolveAppMember(db, {
    workspaceId: "acceptance", employeeId: "acceptance-employee-1", employeeNo: "T0001",
    displayName: "驗收姓名", workspaceRole: "SUPER_ADMIN", isIdentityAdmin: false,
    emailVerified: true, isWorkspaceSuperAdmin: true, credentialVersion: 1, employeeRevision: 1,
  });
  const storedName = await db.prepare("SELECT display_name FROM app_members WHERE id = ?")
    .bind(projected.id).first<{ display_name: string | null }>();
  assertAcceptance(storedName?.display_name === "驗收姓名", "ACCEPT_CYID_NAME_CACHE_NOT_WRITTEN");
  await db.prepare("UPDATE customers SET owner_employee_id = ? WHERE id = ?").bind(projected.id,created.id).run();
  const populated = await new CustomerRepository(db).getDetail(created.id);
  assertAcceptance(populated?.ownerEmployee?.displayName === "驗收姓名", "ACCEPT_CUSTOMER_OWNER_NAME_MISSING");
  await ensureAppMemberProjection(db, "acceptance-employee-1", "T0001", new Date().toISOString(), "驗收姓名");
    const afterStale = await customerService.getDetail(created.id);
  assertAcceptance(afterStale.revision === 2, "ACCEPT_STALE_REVISION_MUTATED");
  assertAcceptance(afterStale.shortName === "D1Updated", "ACCEPT_STALE_WRITE_MUTATED");

  const beforeRollback = await db
    .prepare("SELECT full_name, revision FROM customers WHERE id = ?1")
    .bind(created.id)
    .first<{ full_name: string | null; revision: number }>();
  assertAcceptance(beforeRollback != null, "ACCEPT_ROLLBACK_CUSTOMER_MISSING");

  let rollbackRejected = false;
  try {
    await db.batch([
      db.prepare("UPDATE customers SET full_name = 'ROLLBACK-MUST-NOT-PERSIST' WHERE id = ?1").bind(created.id),
      db.prepare(`
        INSERT INTO audit_events (
          entity_type, entity_key, action, actor_employee_id, occurred_at
        ) VALUES ('customer', ?1, 'acceptance.rollback', 999999, ?2)
      `).bind(String(created.id), t2),
    ]);
  } catch {
    rollbackRejected = true;
  }
  assertAcceptance(rollbackRejected, "ACCEPT_BATCH_FAILURE_NOT_REJECTED");

  const afterRollback = await db
    .prepare("SELECT full_name, revision FROM customers WHERE id = ?1")
    .bind(created.id)
    .first<{ full_name: string | null; revision: number }>();
  assertAcceptance(afterRollback != null, "ACCEPT_ROLLBACK_READ_FAILED");
  assertAcceptance(afterRollback.full_name === beforeRollback.full_name, "ACCEPT_BATCH_ROLLBACK_FAILED");
  assertAcceptance(afterRollback.revision === beforeRollback.revision, "ACCEPT_BATCH_ROLLBACK_REVISION_CHANGED");

  const audit = new AuditService(db);
  const atomicResults = await db.batch([
    db.prepare(`
      UPDATE customers
         SET full_name = ?1, revision = revision + 1, updated_at = ?2, updated_by = 1
       WHERE id = ?3 AND revision = 2
    `).bind("07-3333333", t2, created.id),
    audit.prepareRecord(
      {
        entityType: "customer",
        entityKey: String(created.id),
        action: "acceptance.atomic",
        actorEmployeeId: 1,
        occurredAt: t2,
        after: { fullName: "07-3333333" },
      },
      {
        sql: "EXISTS (SELECT 1 FROM customers WHERE id = ? AND revision = ?)",
        values: [created.id, 3],
      },
    ),
  ]);
  assertAcceptance(Number(atomicResults[0]?.meta?.changes ?? 0) === 1, "ACCEPT_ATOMIC_UPDATE_FAILED");
  assertAcceptance(Number(atomicResults[1]?.meta?.changes ?? 0) === 1, "ACCEPT_ATOMIC_AUDIT_FAILED");

  const atomicRow = await db
    .prepare("SELECT full_name, revision FROM customers WHERE id = ?1")
    .bind(created.id)
    .first<{ full_name: string | null; revision: number }>();
  assertAcceptance(atomicRow?.full_name === "07-3333333" && atomicRow.revision === 3, "ACCEPT_ATOMIC_RESULT_MISMATCH");

  const auditRow = await db
    .prepare(`
      SELECT COUNT(*) AS count
        FROM audit_events
       WHERE entity_type = 'customer'
         AND entity_key = ?1
         AND action = 'acceptance.atomic'
    `)
    .bind(String(created.id))
    .first<{ count: number }>();
  assertAcceptance(Number(auditRow?.count ?? 0) === 1, "ACCEPT_AUDIT_ROW_MISSING");

  await db.prepare(`
    INSERT INTO items (
      id, item_no, name, base_unit,
      cost, cost_tax_mode, store_price, clinic_price,
      is_active, created_at, created_by, updated_at, updated_by, revision
    ) VALUES (
      1001, 'ACCEPT-ITEM-001', 'Acceptance Item', 'EA',
      123456, 'no_tax', 234567, 345678,
      1, ?1, 1, ?1, 1, 1
    )
  `).bind(t0).run();

  const item = await db.prepare(`
    SELECT cost, store_price, clinic_price
      FROM items
     WHERE id = 1001
  `).first<{ cost: number; store_price: number; clinic_price: number }>();
  assertAcceptance(
    item?.cost === 123456 && item.store_price === 234567 && item.clinic_price === 345678,
    "ACCEPT_FIXED_POINT_INTEGER_MISMATCH",
  );

  let foreignKeyRejected = false;
  try {
    await db.prepare(`
      INSERT INTO customer_visits (
        id, customer_id, visit_date, employee_id,
        created_at, created_by, updated_at, updated_by, revision
      ) VALUES (1001, 999999, '2026-09-28', 1, ?1, 1, ?1, 1, 1)
    `).bind(t0).run();
  } catch {
    foreignKeyRejected = true;
  }
  assertAcceptance(foreignKeyRejected, "ACCEPT_FOREIGN_KEY_NOT_ENFORCED");

  const defectColumns = await db
    .prepare("PRAGMA table_info(defect_reports)")
    .all<{ name: string }>();
  const columnNames = new Set(defectColumns.results.map((row) => row.name));
  assertAcceptance(columnNames.has("invalidated_at"), "ACCEPT_DEFECT_INVALIDATED_AT_MISSING");
  assertAcceptance(columnNames.has("invalidated_by"), "ACCEPT_DEFECT_INVALIDATED_BY_MISSING");

  await acceptDefectStaleAudit(db,created.id,1001);
  await acceptSalesOrderStaleAudit(db,created.id,1001);
  await acceptCustomerQuoteStaleMutation(db, created.id, 1001);

  // BD-058: persist direct-to-base conversion rows and test legacy chain read compatibility.
  const itemService = new ItemService(db);
  const componentItem = await itemService.create(
    {
      itemNo: "ACC-COMP-001",
      name: "Acceptance Component",
      baseUnit: "EA",
      cost: "1.2345",
      costTaxMode: "no_tax",
      storePrice: "2.5",
      clinicPrice: "3.75",
      unitConversions: [
        { fromUnit: "BOX", quantity: "12", toUnit: "EA", sortOrder: 0 },
        { fromUnit: "CASE", quantity: "24", toUnit: "EA", sortOrder: 1 },
      ],
    },
    { actorMemberId: 1, now: t3 },
  );
  const finishedItem = await itemService.create(
    {
      itemNo: "ACC-FIN-001",
      name: "Acceptance Finished Item",
      baseUnit: "EA",
      cost: "2",
      costTaxMode: "no_tax",
    },
    { actorMemberId: 1, now: t3 },
  );
  assertAcceptance(componentItem.unitConversions.length === 2, "ACCEPT_ITEM_CONVERSION_ROWS_MISSING");
  const persistedConversions = await db.prepare(`
    SELECT from_unit, quantity, to_unit
      FROM item_unit_conversions
     WHERE item_id = ?1
     ORDER BY sort_order, id
  `).bind(componentItem.id).all<{ from_unit: string; quantity: number; to_unit: string }>();
  const edges = persistedConversions.results.map((row) => ({
    fromUnit: row.from_unit,
    quantityScaled4: row.quantity,
    toUnit: row.to_unit,
  }));
  assertAcceptance(edges.length === 2, "ACCEPT_ITEM_CONVERSION_DB_ROWS_MISSING");
  assertAcceptance(edges[0]?.quantityScaled4 === 120000, "ACCEPT_ITEM_BOX_FACTOR_MISMATCH");
  assertAcceptance(edges[1]?.quantityScaled4 === 240000, "ACCEPT_ITEM_CASE_FACTOR_MISMATCH");
  const convertedCase = convertScaled4Exact(15000, "CASE", "EA", "EA", edges);
  assertAcceptance(convertedCase === 360000, "ACCEPT_ITEM_CHAINED_CONVERSION_MISMATCH");
  const legacyChainedEdges = [
    { fromUnit: "BOX", quantityScaled4: 120000, toUnit: "EA" },
    { fromUnit: "CASE", quantityScaled4: 20000, toUnit: "BOX" },
  ];
  assertAcceptance(convertScaled4Exact(15000, "CASE", "EA", "EA", legacyChainedEdges) === convertedCase,
    "ACCEPT_ITEM_LEGACY_CHAIN_FLATTEN_COMPAT");
  assertAcceptance(
    scaled4ProductToMoney2Exact(convertedCase, 12500) === 4500,
    "ACCEPT_ITEM_EXACT_MONEY_MISMATCH",
  );

  // WO-0.18: the order is plan-only until a dated material issue.
  // Multiple issues reset the stock gauge baseline; adjustments and
  // multiple receipts preserve historical stock entries and reversals.
  await db.prepare(`INSERT INTO contractors(id,entity_type,display_name,is_active,created_at,created_by,updated_at,updated_by,revision)
    VALUES(2001,'organization','Acceptance Contractor',1,?1,1,?1,1,1)`).bind(t3).run();
  const flow = new OutsourcingFlowService(db);
  const flowActor = { actorMemberId:1, now:t4 };
  const outsourcingCreated = await flow.createOrder({
    contractorId:2001, orderDate:"2026-09-28",
    products:[{itemId:finishedItem.id,quantity:"4",unit:"EA"}],
  },flowActor);
  assertAcceptance(outsourcingCreated.statusCode==="pending_issue","ACCEPT_OUTSOURCING_PLAN_ONLY");
  assertAcceptance(await stockBalance(db,2001,componentItem.id)===0,"ACCEPT_OUTSOURCING_PLAN_CHANGED_STOCK");
  const issued = await flow.issue(outsourcingCreated.id,{expectedRevision:outsourcingCreated.revision,date:"2026-09-28",
    items:[{itemId:componentItem.id,quantity:"100",unit:"EA"}]},flowActor);
  assertAcceptance(issued.statusCode==="in_production","ACCEPT_OUTSOURCING_ISSUE_STATUS");
  assertAcceptance(await stockBalance(db,2001,componentItem.id)===1_000_000,"ACCEPT_OUTSOURCING_ISSUE_BALANCE");
  const firstStock = (await flow.stock(2001)).items.find(x=>x.itemId===componentItem.id);
  assertAcceptance(firstStock?.percentage===100,"ACCEPT_OUTSOURCING_FIRST_BASELINE");
  await flow.adjustStock({type:"adjust",contractorId:2001,expectedStockRevision:(await flow.stock(2001,true)).stockRevision,date:"2026-09-28",reason:"盤點差異",
    items:[{itemId:componentItem.id,unit:"EA",actualQuantity:"10"}]},flowActor);
  const ten = (await flow.stock(2001)).items.find(x=>x.itemId===componentItem.id);
  assertAcceptance(ten?.percentage===10,"ACCEPT_OUTSOURCING_TEN_PERCENT");
  const second = await flow.issue(outsourcingCreated.id,{expectedRevision:issued.revision,date:"2026-09-29",
    items:[{itemId:componentItem.id,quantity:"100",unit:"EA"}]},flowActor);
  const fresh = (await flow.stock(2001)).items.find(x=>x.itemId===componentItem.id);
  assertAcceptance(fresh?.percentage===100&&fresh?.quantity==="110","ACCEPT_OUTSOURCING_SECOND_BASELINE");
  await flow.adjustStock({type:"adjust",contractorId:2001,expectedStockRevision:(await flow.stock(2001,true)).stockRevision,date:"2026-09-29",reason:"盤點差異",
    items:[{itemId:componentItem.id,unit:"EA",actualQuantity:"5"}]},flowActor);
  const five = (await flow.stock(2001)).items.find(x=>x.itemId===componentItem.id);
  assertAcceptance(five?.percentage===5,"ACCEPT_OUTSOURCING_FIVE_PERCENT");
  const third = await flow.issue(outsourcingCreated.id,{expectedRevision:second.revision,date:"2026-09-30",
    items:[{itemId:componentItem.id,quantity:"100",unit:"EA"}]},flowActor);
  const reset = (await flow.stock(2001)).items.find(x=>x.itemId===componentItem.id);
  assertAcceptance(reset?.percentage===100&&reset?.quantity==="105","ACCEPT_OUTSOURCING_THIRD_BASELINE");
  const delivered = await flow.createInspection(outsourcingCreated.id,{expectedRevision:third.revision,date:"2026-09-30",
    items:[{orderProductId:outsourcingCreated.products[0].id,counted:"1",unit:"EA"}],stockIn:{date:"2026-09-30",erpNo:"ERP-TEST"}},flowActor);
  assertAcceptance(delivered.stockIns.length===1&&delivered.statusCode==="in_production","ACCEPT_OUTSOURCING_FIRST_STOCK_IN");
  const delivered2 = await flow.createInspection(outsourcingCreated.id,{expectedRevision:delivered.revision,date:"2026-10-01",
    items:[{orderProductId:outsourcingCreated.products[0].id,counted:"3",unit:"EA"}],stockIn:{date:"2026-10-01",erpNo:"ERP-TEST-2"}},flowActor);
  assertAcceptance(delivered2.stockIns.length===2&&delivered2.statusCode==="delivered","ACCEPT_OUTSOURCING_MULTI_STOCK_IN");
  const reversed = await flow.cancelStockIn(outsourcingCreated.id,delivered2.stockIns[0].id,
    {expectedRevision:delivered2.revision},flowActor);
  assertAcceptance(reversed.statusCode!=="delivered"&&reversed.statusCode!=="pending_issue","ACCEPT_OUTSOURCING_CANCEL_STOCK_IN");
  assertAcceptance(await stockBalance(db,2001,componentItem.id)===1_050_000,"ACCEPT_OUTSOURCING_RETAIN_STOCK");
  assertAcceptance((await db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE entity_type='outsourcing_order' AND entity_key=?")
    .bind(outsourcingCreated.outsourcing_ref).first<{n:number}>())!.n>=6,"ACCEPT_OUTSOURCING_AUDIT");
  
  // WorkLog domain: owner creates/submits, reviewer finalizes corrected Work Days
  // and scores, statistics read the stored finalized result, then cancel-review
  // returns to pending_review and clears the current finalized projection.
  await db.prepare(`
    INSERT INTO app_members (
      id, identity_employee_id, employee_no, is_active, created_at, updated_at
    ) VALUES (2, 'acceptance-reviewer-2', 'T0002', 1, ?1, ?1)
  `).bind(t3).run();
  await db.batch([
    db.prepare(`
      INSERT INTO work_log_categories (
        id, code, name, input_mode, sort_order, is_active, updated_at, updated_by
      ) VALUES (3001, 'ACC-BOOL', 'Acceptance Boolean', 'boolean', 0, 1, ?1, 1)
    `).bind(t3),
    db.prepare(`
      INSERT INTO work_log_categories (
        id, code, name, input_mode, unit_label, sort_order, is_active, updated_at, updated_by
      ) VALUES (3002, 'ACC-QTY', 'Acceptance Quantity', 'quantity', '件', 1, 1, ?1, 1)
    `).bind(t3),
    db.prepare(`
      INSERT INTO work_log_platforms (
        id, code, name, sort_order, is_active, updated_at, updated_by
      ) VALUES (3001, 'ACC-PLATFORM', 'Acceptance Platform', 0, 1, ?1, 1)
    `).bind(t3),
  ]);

  await db.prepare("UPDATE app_members SET worklog_scoring=1 WHERE id=1").run();
  const workLogService = new WorkLogService(db);
  const workLogCreated = await workLogService.create(
    {
      logDate: "2026-09-28",
      dateFrom: "2026-09-28",
      dateTo: "2026-09-28",
      workDays: "2",
      typeCode: "daily",
      entries: [
        {
          entryTypeCode: "standard",
          content: "Acceptance A",
          platformId: 3001,
          sortOrder: 0,
          categories: [
            { workLogCategoryId: 3001, quantity: "1", sortOrder: 0 },
          ],
        },
        {
          entryTypeCode: "standard",
          content: "Acceptance B",
          platformId: 3001,
          sortOrder: 1,
          categories: [
            { workLogCategoryId: 3002, quantity: "3", sortOrder: 0 },
          ],
        },
      ],
    },
    { actorMemberId: 1, now: t6 },
  );
  assertAcceptance(workLogCreated.statusCode === "created", "ACCEPT_WORKLOG_CREATE_STATUS");
  assertAcceptance(workLogCreated.entries.length === 2, "ACCEPT_WORKLOG_CREATE_ENTRIES");

  const workLogRepository = new WorkLogRepository(db);
  const workLogPersistence = new WorkLogPersistence(db);
  async function workLogAuditCount(): Promise<number> {
    const row = await db.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE entity_type='work_log' AND entity_key=?")
      .bind(String(workLogCreated.id)).first<{ count: number }>();
    return Number(row?.count ?? 0);
  }
  async function assertWorkLogRejected(action: () => Promise<unknown>, expectedCode: string): Promise<void> {
    const before = JSON.stringify(await workLogService.getDetail(workLogCreated.id, { actorMemberId: 1 }));
    const auditCount = await workLogAuditCount();
    let caught: string | null = null;
    try { await action(); } catch (error) { caught = errorCode(error); }
    assertAcceptance(caught === expectedCode, "ACCEPT_WORKLOG_EXPECTED_" + expectedCode);
    assertAcceptance(JSON.stringify(await workLogService.getDetail(workLogCreated.id, { actorMemberId: 1 })) === before,
      "ACCEPT_WORKLOG_DENIED_WRITE_CHANGED_DETAIL");
    assertAcceptance(await workLogAuditCount() === auditCount, "ACCEPT_WORKLOG_DENIED_WRITE_ADDED_AUDIT");
  }
  const submitState = await workLogRepository.getRecordState(workLogCreated.id);
  assertAcceptance(submitState, "ACCEPT_WORKLOG_SUBMIT_STATE");
  await assertWorkLogRejected(() => workLogService.submitForReview(workLogCreated.id,
    { expectedRevision: workLogCreated.revision }, { actorMemberId: 2, now: t7 }), "WORK_LOG_ACCESS_DENIED");
  await assertWorkLogRejected(() => workLogService.getDetail(workLogCreated.id, { actorMemberId: 2 }), "WORK_LOG_ACCESS_DENIED");
  const workLogSubmitted = await workLogService.submitForReview(
    workLogCreated.id,
    { expectedRevision: workLogCreated.revision, reason: "acceptance submit" },
    { actorMemberId: 1, now: t7 },
  );
  assertAcceptance(workLogSubmitted.statusCode === "pending_review", "ACCEPT_WORKLOG_SUBMIT_STATUS");

  assertAcceptance(!await workLogPersistence.transition(submitState, "pending_review", "work_log.review.submitted",
    { expectedRevision: submitState.revision, reason: "stale submit replay" }, { actorMemberId: 1, now: t7 }),
    "ACCEPT_WORKLOG_STALE_SUBMIT_CHANGED");
  assertAcceptance(await workLogAuditCount() === 1, "ACCEPT_WORKLOG_STALE_SUBMIT_DUPLICATE_AUDIT");
  assertAcceptance(JSON.stringify(await workLogService.getDetail(workLogCreated.id, { actorMemberId: 1 })) === JSON.stringify(workLogSubmitted),
    "ACCEPT_WORKLOG_STALE_SUBMIT_CHANGED_DETAIL");
  await assertWorkLogRejected(() => workLogService.submitForReview(workLogCreated.id,
    { expectedRevision: workLogCreated.revision }, { actorMemberId: 1, now: t7 }), "WORK_LOG_REVISION_CONFLICT");
  await assertWorkLogRejected(() => workLogService.withdrawReview(workLogCreated.id,
    { expectedRevision: workLogSubmitted.revision }, { actorMemberId: 2, now: t7 }), "WORK_LOG_ACCESS_DENIED");
  const reviewState = await workLogRepository.getRecordState(workLogCreated.id);
  assertAcceptance(reviewState, "ACCEPT_WORKLOG_REVIEW_STATE");
  const reviewEntries = workLogSubmitted.entries.map((entry, index) => ({
    entryId: entry.id,
    reviewRemark: index === 0 ? "first" : "second",
    reviewScore: index === 0 ? "10" : "20",
  }));
  await assertWorkLogRejected(() => workLogService.review(workLogCreated.id,
    { expectedRevision: workLogSubmitted.revision, workDays: "2.5", entries: reviewEntries },
    { actorMemberId: 1, now: t8 }), "WORK_LOG_REVIEW_NOT_ALLOWED");
  const workLogReviewed = await workLogService.review(
    workLogSubmitted.id,
    {
      expectedRevision: workLogSubmitted.revision,
      workDays: "2.5",
      reviewRemark: "acceptance reviewed",
      entries: reviewEntries,
    },
    { actorMemberId: 2, now: t8, allowReview: true, allowCrossEmployeeRead: true },
  );
  assertAcceptance(workLogReviewed.statusCode === "reviewed", "ACCEPT_WORKLOG_REVIEW_STATUS");
  assertAcceptance(parseScaled4(workLogReviewed.workDays) === 25000, "ACCEPT_WORKLOG_REVIEW_WORK_DAYS");
  assertAcceptance(parseScaled4(workLogReviewed.finalScore ?? "0") === 300000, "ACCEPT_WORKLOG_FINAL_SCORE");
  assertAcceptance(parseScaled4(workLogReviewed.averageDailyScore ?? "0") === 120000, "ACCEPT_WORKLOG_AVERAGE_SCORE");
  assertAcceptance(
    workLogReviewed.entries.every((entry) => entry.reviewScore != null),
    "ACCEPT_WORKLOG_ENTRY_SCORE_MISSING",
  );

  const reviewedSnapshot = JSON.stringify(workLogReviewed);
  assertAcceptance(!await workLogPersistence.review(reviewState,
    normalizeReviewWorkLogRequest({ expectedRevision: reviewState.revision, workDays: "9", entries: reviewEntries }),
    900000, 100000, { actorMemberId: 2, now: t8, allowReview: true }), "ACCEPT_WORKLOG_STALE_REVIEW_CHANGED");
  assertAcceptance(await workLogAuditCount() === 2, "ACCEPT_WORKLOG_STALE_REVIEW_DUPLICATE_AUDIT");
  assertAcceptance(JSON.stringify(await workLogService.getDetail(workLogCreated.id, { actorMemberId: 1 })) === reviewedSnapshot,
    "ACCEPT_WORKLOG_STALE_REVIEW_CHANGED_DETAIL");
  const restrictedStats = await workLogService.statistics({ employeeId: 1 }, { actorMemberId: 2 });
  assertAcceptance(restrictedStats.reviewedCount === 0, "ACCEPT_WORKLOG_CROSS_EMPLOYEE_STATS_LEAK");
  const reviewedStats = await workLogService.statistics(
    { employeeId: 1 },
    { actorMemberId: 2, allowCrossEmployeeRead: true },
  );
  assertAcceptance(reviewedStats.reviewedCount === 1, "ACCEPT_WORKLOG_STATS_COUNT");
  assertAcceptance(parseScaled4(reviewedStats.totalWorkDays) === 25000, "ACCEPT_WORKLOG_STATS_WORK_DAYS");
  assertAcceptance(parseScaled4(reviewedStats.totalFinalScore) === 300000, "ACCEPT_WORKLOG_STATS_FINAL_SCORE");
  assertAcceptance(
    parseScaled4(reviewedStats.weightedAverageDailyScore ?? "0") === 120000,
    "ACCEPT_WORKLOG_STATS_AVERAGE",
  );

  const cancelState = await workLogRepository.getRecordState(workLogCreated.id);
  assertAcceptance(cancelState, "ACCEPT_WORKLOG_CANCEL_STATE");
  await assertWorkLogRejected(() => workLogService.cancelReview(workLogCreated.id,
    { expectedRevision: workLogReviewed.revision }, { actorMemberId: 1, now: t9 }), "WORK_LOG_REVIEW_NOT_ALLOWED");
  const workLogCancelled = await workLogService.cancelReview(
    workLogReviewed.id,
    { expectedRevision: workLogReviewed.revision, reason: "acceptance cancel review" },
    { actorMemberId: 2, now: t9, allowReview: true, allowCrossEmployeeRead: true },
  );
  assertAcceptance(workLogCancelled.statusCode === "pending_review", "ACCEPT_WORKLOG_CANCEL_STATUS");
  assertAcceptance(workLogCancelled.reviewedBy == null, "ACCEPT_WORKLOG_CANCEL_REVIEWER_NOT_CLEARED");
  assertAcceptance(workLogCancelled.finalScore == null, "ACCEPT_WORKLOG_CANCEL_FINAL_SCORE_NOT_CLEARED");
  assertAcceptance(workLogCancelled.averageDailyScore == null, "ACCEPT_WORKLOG_CANCEL_AVERAGE_NOT_CLEARED");
  assertAcceptance(
    workLogCancelled.entries.every((entry) => entry.reviewScore == null && entry.reviewRemark == null),
    "ACCEPT_WORKLOG_CANCEL_ENTRY_REVIEW_NOT_CLEARED",
  );
  assertAcceptance(!await workLogPersistence.cancelReview(cancelState,
    { expectedRevision: cancelState.revision, reason: "stale cancel replay" },
    { actorMemberId: 2, now: t9, allowReview: true }), "ACCEPT_WORKLOG_STALE_CANCEL_CHANGED");
  assertAcceptance(await workLogAuditCount() === 3, "ACCEPT_WORKLOG_STALE_CANCEL_DUPLICATE_AUDIT");
  assertAcceptance(JSON.stringify(await workLogService.getDetail(workLogCreated.id, { actorMemberId: 1 })) === JSON.stringify(workLogCancelled),
    "ACCEPT_WORKLOG_STALE_CANCEL_CHANGED_DETAIL");
  const cancelledStats = await workLogService.statistics(
    { employeeId: 1 },
    { actorMemberId: 2, allowCrossEmployeeRead: true },
  );
  assertAcceptance(cancelledStats.reviewedCount === 0, "ACCEPT_WORKLOG_CANCELLED_STATS_STILL_ACTIVE");
  const workLogAudit = await db.prepare(`
    SELECT COUNT(*) AS count
      FROM audit_events
     WHERE entity_type = 'work_log'
       AND entity_key = ?1
       AND action IN ('work_log.review.submitted', 'work_log.reviewed', 'work_log.review.cancelled')
  `).bind(String(workLogCreated.id)).first<{ count: number }>();
  assertAcceptance(Number(workLogAudit?.count ?? 0) === 3, "ACCEPT_WORKLOG_AUDIT_SEQUENCE_MISSING");

  const withdrawState = await workLogRepository.getRecordState(workLogCreated.id);
  assertAcceptance(withdrawState, "ACCEPT_WORKLOG_WITHDRAW_STATE");
  const withdrawn = await workLogService.withdrawReview(workLogCreated.id,
    { expectedRevision: workLogCancelled.revision, reason: "acceptance withdraw" }, { actorMemberId: 1, now: t9 });
  assertAcceptance(withdrawn.statusCode === "created" && withdrawn.revision === workLogCancelled.revision + 1,
    "ACCEPT_WORKLOG_WITHDRAW_STATE_REVISION");
  assertAcceptance(!await workLogPersistence.transition(withdrawState, "created", "work_log.review.withdrawn",
    { expectedRevision: withdrawState.revision, reason: "stale withdraw replay" }, { actorMemberId: 1, now: t9 }),
    "ACCEPT_WORKLOG_STALE_WITHDRAW_CHANGED");
  assertAcceptance(await workLogAuditCount() === 4, "ACCEPT_WORKLOG_STALE_WITHDRAW_DUPLICATE_AUDIT");
  assertAcceptance(JSON.stringify(await workLogService.getDetail(workLogCreated.id, { actorMemberId: 1 })) === JSON.stringify(withdrawn),
    "ACCEPT_WORKLOG_STALE_WITHDRAW_CHANGED_DETAIL");
  await assertWorkLogRejected(() => workLogService.withdrawReview(workLogCreated.id,
    { expectedRevision: withdrawState.revision }, { actorMemberId: 1, now: t9 }), "WORK_LOG_REVISION_CONFLICT");
  await assertWorkLogRejected(() => workLogService.withdrawReview(workLogCreated.id,
    { expectedRevision: withdrawn.revision }, { actorMemberId: 1, now: t9 }), "WORK_LOG_TRANSITION_NOT_ALLOWED");

  await db.prepare("UPDATE app_members SET worklog_scoring=0 WHERE id=1").run();
  const ownerContext={actorMemberId:1,now:t9};
  const supervisor={actorMemberId:2,allowReview:true,allowCrossEmployeeRead:true,now:t9};
  const ordinaryInput={note:"整張備註",logDate:"2026-09-29",dateFrom:"2026-09-29",dateTo:"2026-09-29",workDays:"1",typeCode:"日誌",entries:[{entryTypeCode:"工作",content:"整理門市",note:"測試備註"}]};
  const ordinary=await workLogService.create(ordinaryInput,ownerContext);
  assertAcceptance(!ordinary.scoring&&ordinary.entries[0]?.note==="測試備註","WORKLOG_NOTE");
  const sent=await workLogService.submitForReview(ordinary.id,{expectedRevision:ordinary.revision},ownerContext);
  const back=await workLogService.withdrawReview(sent.id,{expectedRevision:sent.revision},ownerContext);
  assertAcceptance(back.statusCode==="created","WORKLOG_WITHDRAW");
  const changed=await workLogService.updateCreated(back.id,{...ordinaryInput,expectedRevision:back.revision},ownerContext);
  const resent=await workLogService.submitForReview(back.id,{expectedRevision:changed.revision},ownerContext);
  assertAcceptance(resent.statusCode==="pending_review","WORKLOG_RESUBMIT");
  const returned=await workLogService.returnForEdit(resent.id,{expectedRevision:resent.revision,reason:"退回測試"},{actorMemberId:2,now:t9,allowReview:true});
  assertAcceptance(returned.statusCode==="created"&&returned.returnReason==="退回測試"&&returned.returnedAt===t9,"WORKLOG_RETURN");
  const again=await workLogService.submitForReview(returned.id,{expectedRevision:returned.revision},ownerContext);
  assertAcceptance(again.statusCode==="pending_review"&&again.returnReason===null,"WORKLOG_RETURN_CLEARED");
  resent.revision=again.revision;
  let blocked=false;
  try{await workLogService.review(resent.id,{expectedRevision:resent.revision,workDays:"1",entries:[]},{...ownerContext,allowReview:true})}
  catch(e){blocked=errorCode(e)==="WORK_LOG_REVIEW_NOT_ALLOWED"}
  assertAcceptance(blocked,"WORKLOG_SELF_CONFIRM");
  const approved=await workLogService.review(resent.id,{expectedRevision:resent.revision,workDays:"1",entries:[],reviewRemark:"已閱"},supervisor);
  const confirmed=await workLogService.getDetail(approved.id,ownerContext);
  assertAcceptance(confirmed.note==="整張備註"&&confirmed.entries[0]?.note==="測試備註"&&confirmed.reviewRemark==="已閱"&&confirmed.reviewedBy===2&&!!confirmed.reviewedAt,"WORKLOG_COMMENT");
  assertAcceptance(approved.statusCode==="reviewed"&&approved.finalScore===null,"WORKLOG_NO_SCORE");
  assertAcceptance(!(await workLogService.statistics({employeeId:1},supervisor)).reviewedCount,"WORKLOG_NO_SCORE_STATS");
  let locked=false;
  try{await workLogService.updateCreated(approved.id,{...ordinaryInput,expectedRevision:approved.revision},ownerContext)}
  catch(e){locked=errorCode(e)==="WORK_LOG_EDIT_NOT_ALLOWED"}
  assertAcceptance(locked,"WORKLOG_LOCK");
  await acceptHrPhase1(db);
  await acceptHrPhase2a(db);
  await acceptHrPhase2b(db,hrFiles);
  await acceptHrPayroll(db);
  await acceptSettingsAuditHttp(db);
  await acceptBusinessHttpAuthority(db, componentItem.id, finishedItem.id);
  await acceptModuleAccessGroups(db);
  await acceptProgramCatalog(db);
  await acceptRetiredIdentitySource(db);
  await acceptEquipmentMaintenance(db);
  await acceptPortableRecovery(db, restoreDb);
  await acceptRetiredIdentityRestore(db, restoreDb);
  await acceptTieredBackup(db, bucket);
  await acceptIsolatedRecovery(db, rehearsalDb, bucket);

  return {
    portableBackupRecovery: true,
    equipmentMaintenance: true,
    tieredBackup: true,
    isolatedRecovery: true,
    settingsAuditHttpAuthority: true,
    businessHttpAuthority: true,
    moduleAccessGroups: true,
    retiredEntityIds: true,
    programCatalog: true,
    hrPhase1: true,
    hrPhase2a: true,
    hrPhase2b: true,
    hrPayroll: true,
    customerBatchCreate: true,
    optimisticRevision: true,
    batchRollback: true,
    auditAtomicBatch: true,
    fixedPointIntegers: true,
    foreignKeys: true,
    defectInvalidationMigration: true,
    itemConversionExact: true,
    outsourcingReversalStock: true,
    workLogReviewLifecycle: true,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== "/__d1_acceptance") {
      return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
    }

    try {
      const checks = await runAcceptance(env.DB, env.RESTORE_DB, env.BACKUP_R2, env.REHEARSAL_DB, env.HR_FILES);
      return jsonResponse({ ok: true, checks });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return jsonResponse({ ok: false, error: message }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
