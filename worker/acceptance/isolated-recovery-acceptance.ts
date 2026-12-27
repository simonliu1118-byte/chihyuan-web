import { BackupService } from "../backup/backup-service";
import { R2BackupProvider } from "../backup/r2-provider";
import { BackupRehearsals, type RehearsalInput } from "../backup/rehearsal";
import type { BackupStorageProvider, Cell } from "../backup/portable-backup";
import { exportPortableBackup } from "../../scripts/test-support/portable-backup";
import { finish } from "./tiered-backup-acceptance";
function assert(value: unknown, code: string): asserts value { if (!value) throw new Error(code); }
async function rejects(action: () => Promise<unknown>, code: string) { let failed = false; try { await action(); } catch { failed = true; } assert(failed, code); }
/** A whole guarded restore on the real local D1 and R2. scripts/backup-restore.test.mjs has the large-data and fault cases. */
export async function acceptIsolatedRecovery(db: D1Database, target: D1Database, bucket: R2Bucket): Promise<void> {
  const stored = new Map<string, Uint8Array>();
  let failGcs = false;
  const gcs: BackupStorageProvider = {
    async putObject(key, bytes) { if (failGcs) throw new Error("Synthetic GCS outage"); stored.set(key, bytes.slice()); },
    async getObject(key) { return stored.get(key)?.slice() ?? null; },
    async listObjects(prefix) { return [...stored].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, byteSize: value.length, versionToken: "synthetic" })); },
    async deleteObject(key) { stored.delete(key); },
  };
  const workspaceScope = "acceptance-workspace", service = new BackupService(db, workspaceScope, "0.7.3", { r2: new R2BackupProvider(bucket), gcs });
  const engine = new BackupRehearsals(db, workspaceScope, service), generation = "20261001a1";
  const context = { now: "2026-11-01T11:00:00.000Z", actorMemberId: 1, requestId: "synthetic-rehearsal-select" };
  const id = await finish(service, await service.create("manual", context), context);
  const input: RehearsalInput = { backupId: id, selectionConfirmation: id, targetConfirmation: "isolated_empty_database", role: "SUPER_ADMIN", isActive: true,
    provider: "gcs", targetGeneration: generation };
  const exported = async () => (await exportPortableBackup(target, { workspaceScope, appVersion: "0.7.3" }));
  const pristine = (await exported()).manifest.totalRecordCount;
  await rejects(() => engine.start(target, { ...input, role: "ADMIN" }, context), "ACCEPT_RECOVERY_ADMIN_ACCESS");
  await rejects(() => engine.start(target, { ...input, isActive: false }, context), "ACCEPT_RECOVERY_INACTIVE_ACCESS");
  await rejects(() => engine.start(target, { ...input, selectionConfirmation: "other" }, context), "ACCEPT_RECOVERY_SELECTION_CONFIRMATION");
  await rejects(() => engine.start(target, input, { ...context, actorMemberId: null }), "ACCEPT_RECOVERY_MISSING_ACTOR");
  await rejects(() => engine.start(db, input, context), "ACCEPT_RECOVERY_SOURCE_AS_TARGET");
  const rehearse = async (requestId: string) => {
    let state = await engine.start(target, input, { ...context, requestId });
    for (let step = 0; step < 100 && state.phase !== "completed"; step++) state = await engine.advance(target, state.rehearsalId, generation, context.now);
    assert(state.phase === "completed", "ACCEPT_RECOVERY_NEVER_FINISHED");
    return state;
  };
  failGcs = true;
  await rejects(() => rehearse("synthetic-rehearsal-safety-failed"), "ACCEPT_RECOVERY_UNVERIFIED_SAFETY_COPY");
  assert((await exported()).manifest.totalRecordCount === pristine, "ACCEPT_RECOVERY_TARGET_CHANGED_BEFORE_SAFETY");
  failGcs = false;
  const liveCustomers = await db.prepare("SELECT * FROM customers ORDER BY id").all();
  const result = await rehearse("synthetic-rehearsal-success");
  assert(result.provider === "gcs" && result.safetyBackupId && result.safetyBackupId !== id, "ACCEPT_RECOVERY_SOURCE_OR_SAFETY_ID");
  // The restored database, exported again, holds exactly the rows of the backup's files.
  const manifest = await service.readManifest(await service.getSet(id), "gcs"), rows: Record<string, Cell[][]> = {};
  for (const table of Object.keys(manifest.columns)) rows[table] = [];
  for (const part of manifest.parts)
    for (const entry of JSON.parse(new TextDecoder().decode(await service.readPart(id, "gcs", part))) as { table: string; rows: Cell[][] }[]) rows[entry.table].push(...entry.rows);
  const recovered = JSON.parse(new TextDecoder().decode((await exported()).dataBytes)) as { tables: Record<string, { rows: Cell[][] }> };
  for (const table of Object.keys(rows)) assert(JSON.stringify(recovered.tables[table].rows) === JSON.stringify(rows[table]), `ACCEPT_RECOVERY_DATA_RECONCILIATION_${table}`);
  assert((await target.prepare("PRAGMA foreign_key_check").all()).results.length === 0, "ACCEPT_RECOVERY_FOREIGN_KEYS");
  assert(JSON.stringify((await db.prepare("SELECT * FROM customers ORDER BY id").all()).results) === JSON.stringify(liveCustomers.results), "ACCEPT_RECOVERY_LIVE_CUSTOMERS_CHANGED");
  const audit = await db.prepare("SELECT action,actor_employee_id,metadata_json FROM audit_events WHERE request_id=? AND action LIKE 'backup.rehearsal.%' ORDER BY id")
    .bind("synthetic-rehearsal-success").all<{ action: string; actor_employee_id: number; metadata_json: string }>();
  assert(audit.results.length === 2 && audit.results.every(row => row.actor_employee_id === 1 && JSON.parse(row.metadata_json).safetyBackupId === result.safetyBackupId)
    && audit.results[1].action === "backup.rehearsal.verified", "ACCEPT_RECOVERY_STRUCTURED_AUDIT");
  await rejects(() => rehearse("synthetic-rehearsal-nonempty"), "ACCEPT_RECOVERY_NONEMPTY_TARGET");
}
