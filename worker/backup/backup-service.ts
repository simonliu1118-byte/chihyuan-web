import { AuditService } from "../audit/audit-service";
import { quarterlyRehearsalReminder, type QuarterlyRehearsalReminder } from "../../shared/backup-quarterly";
import { BACKUP_REHEARSAL_ERROR_MESSAGES, type BackupHistory, type BackupProvider, type BackupRehearsalHistoryEntry } from "../../shared/backups";
import { exportPortableBackup, restoreIntoEmptyDatabase, validateEmptyBackupTarget, sha256, uploadBackup, verifyBackupBatch, storeVerifiedCopy, verifyPortableBackup, type BackupStorageProvider, type PortableBackup } from "./portable-backup";
import { BACKUP_ID, storageCheck } from "./storage-guard";

type ProviderCode = "r2" | "gcs";
const COPY_ERROR_CODES = new Set(["BACKUP_GCS_AUTH_FAILED", "BACKUP_GCS_REQUEST_FAILED", "BACKUP_GCS_UPLOAD_DENIED",
  "BACKUP_GCS_UPLOAD_BILLING_REQUIRED", "BACKUP_GCS_BUCKET_UNAVAILABLE", "BACKUP_GCS_UPLOAD_FAILED", "BACKUP_GCS_READ_FAILED",
  "BACKUP_READBACK_MISSING", "BACKUP_COPY_BYTES_CHANGED", "BACKUP_STORAGE_COLLISION", "BACKUP_STORAGE_CAPACITY_EXCEEDED"]);
export interface BackupContext { now: string; actorMemberId: number | null; requestId: string }
type Context = BackupContext;
interface SetRow { backup_id: string; created_at: string; data_sha256: string; data_byte_length: number; total_record_count: number; status_code: string }
export async function loadBackupHistory(db: D1Database, workspace: string, configured: boolean): Promise<BackupHistory> {
  const results = await db.batch([
    db.prepare(`SELECT backup_id, created_at, app_version, schema_version, data_sha256,
      data_byte_length, total_record_count, status_code, trigger_kind FROM backup_sets
      WHERE workspace_scope=? ORDER BY created_at DESC, backup_id DESC LIMIT 50`).bind(workspace),
    db.prepare(`SELECT backup_id, provider_code, status_code, verified_at, last_error_code, lease_until
      FROM backup_copies WHERE backup_id IN (SELECT backup_id FROM backup_sets WHERE workspace_scope=?
      ORDER BY created_at DESC, backup_id DESC LIMIT 50) ORDER BY backup_id, provider_code`).bind(workspace),
  ]);
  const copies = results[1].results as { backup_id: string; provider_code: BackupProvider; status_code: string;
    verified_at: string | null; last_error_code: string | null; lease_until: string | null }[];
  return { configured, sets: (results[0].results as (SetRow & { app_version: string; schema_version: string; trigger_kind: string })[]).map(row => {
    const children = copies.filter(copy => copy.backup_id === row.backup_id);
    return { backupId: row.backup_id, createdAt: row.created_at, appVersion: row.app_version, schemaVersion: row.schema_version,
      dataSha256: row.data_sha256, byteLength: row.data_byte_length, recordCount: row.total_record_count,
      status: row.status_code, triggerKind: row.trigger_kind,
      copies: children.map(copy => ({ provider: copy.provider_code, status: copy.status_code, verifiedAt: copy.verified_at, errorCode: copy.last_error_code })),
      canRetry: configured && children.some(copy => copy.provider_code === "r2" && copy.status_code === "verified")
        && children.some(copy => copy.provider_code === "gcs" && ["pending", "failed"].includes(copy.status_code)
          && (!copy.lease_until || copy.lease_until <= new Date().toISOString())),
    };
  }) };
}
/** Workspace-scoped quarterly and backup health checks for the Super Admin notice.
 * This is independent from the 90-day diagnostic history window. */
export async function loadQuarterlyRehearsalReminder(db: D1Database, workspace: string, now: string): Promise<QuarterlyRehearsalReminder> {
  const policy = quarterlyRehearsalReminder(now, null);
  const match = /^(\d{4})-Q([1-4])$/.exec(policy.quarter);
  if (!match) throw Error("BACKUP_TIME_INVALID");
  const start = new Date(Date.UTC(Number(match[1]), (Number(match[2]) - 1) * 3, 1) - 8 * 3600000).toISOString();
  const last = await db.prepare(`SELECT ae.occurred_at FROM audit_events ae
    JOIN backup_sets bs ON bs.backup_id=ae.entity_key AND bs.workspace_scope=?
    WHERE ae.entity_type='backup' AND ae.action='backup.rehearsal.verified'
      AND ae.occurred_at>=? AND ae.occurred_at<=?
    ORDER BY ae.occurred_at DESC, ae.id DESC LIMIT 1`).bind(workspace, start, now).first<{occurred_at:string}>();
  const reminder = quarterlyRehearsalReminder(now, last?.occurred_at ?? null);
  // Do not alert on a first failure, or while the retry window is still open.
  const local = new Date(Date.parse(now) + 8 * 3600000);
  if (local.getUTCHours() * 60 + local.getUTCMinutes() < 270) local.setUTCDate(local.getUTCDate() - 1);
  const cutoff = "daily:" + local.toISOString().slice(0, 10);
  const recent = await db.prepare(`SELECT substr(s.trigger_key,1,16) AS day,
      max(CASE WHEN c.provider_code='r2' AND c.status_code='verified' THEN 1 ELSE 0 END) AS r2,
      max(CASE WHEN c.provider_code='gcs' AND c.status_code='verified' THEN 1 ELSE 0 END) AS gcs
    FROM backup_sets s LEFT JOIN backup_copies c USING(backup_id)
    WHERE s.workspace_scope=? AND s.trigger_kind='scheduled' AND s.trigger_key BETWEEN ? AND ?
    GROUP BY day ORDER BY day DESC`).bind(workspace, "daily:" + new Date(local.getTime() - 7 * 86400000)
      .toISOString().slice(0,10), cutoff + ":retry").all<{ day: string; r2: number; gcs: number }>();
  const nights = recent.results.filter(r => /^daily:\d{4}-\d\d-\d\d$/.test(r.day));
  const crossCloud = nights.find(n => taiwanBackupPolicy(n.day.slice(6) + "T00:00:00Z").gcs);
  const incompleteCopies = [];
  if (nights[0] && !nights[0].r2) incompleteCopies.push(nights[0].day.slice(6) + " R2");
  if (crossCloud && !crossCloud.gcs) incompleteCopies.push(crossCloud.day.slice(6) + " GCS");
  return incompleteCopies.length ? { ...reminder, incompleteCopies } : reminder;
}
// Only stable, public-safe codes may be persisted or shown. No exception text, stack or data payload.
function safeRehearsalCode(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  return Object.hasOwn(BACKUP_REHEARSAL_ERROR_MESSAGES, code) ? code : "BACKUP_RECOVERY_UNAVAILABLE";
}
/** A target is consumed once restore starts, including uncertain post-write failures. Preflight failures do not consume a still-empty target.
 * Every generation is unique; legacy Audit lacking generations remains protected by
 * the separate actual target-empty validation (fail-closed).
 */
export async function isRecoveryGenerationConsumed(db: D1Database, workspace: string, generation: string): Promise<boolean> {
  if (!/^(legacy|[0-9]{8}[a-z0-9]{1,6})$/.test(generation)) return true;
  const row = await db.prepare(`SELECT ae.id FROM audit_events ae
    JOIN backup_sets bs ON bs.backup_id=ae.entity_key AND bs.workspace_scope=?
    WHERE ae.entity_type='backup'
      AND ae.action IN ('backup.rehearsal.started','backup.rehearsal.verified')
      AND json_extract(ae.metadata_json, '$.targetGeneration')=?
    ORDER BY ae.occurred_at DESC LIMIT 1`).bind(workspace, generation).first<{id:number}>();
  return !!row;
}
/** Recent Super Admin-only recovery attempts, read from the existing Audit Core (no new D1 schema). */
export async function loadBackupRehearsals(db: D1Database, workspace: string): Promise<BackupRehearsalHistoryEntry[]> {
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const rows = await db.prepare(`SELECT ae.id, ae.entity_key, ae.action, ae.occurred_at, ae.request_id, ae.metadata_json
    FROM audit_events ae JOIN backup_sets bs ON bs.backup_id=ae.entity_key AND bs.workspace_scope=?
    WHERE ae.entity_type='backup' AND ae.action IN
      ('backup.rehearsal.started','backup.rehearsal.verified','backup.rehearsal.failed')
      AND ae.occurred_at>=?
    ORDER BY ae.occurred_at DESC, ae.id DESC LIMIT 100`).bind(workspace, since).all<{
    id: number; entity_key: string; action: string; occurred_at: string; request_id: string | null; metadata_json: string | null;
  }>();
  const seen = new Set<string>(), history: BackupRehearsalHistoryEntry[] = [];
  for (const row of rows.results ?? []) {
    // Start and terminal events for the same attempt share a requestId. Newest wins.
    const key = row.request_id ?? String(row.id);
    if (seen.has(key)) continue;
    seen.add(key);
    let metadata: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(row.metadata_json ?? "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) metadata = parsed as Record<string, unknown>;
    } catch { /* Old Audit may lack metadata. */ }
    const provider = metadata.provider === "r2" || metadata.provider === "gcs" ? metadata.provider : null;
    const phase = typeof metadata.phase === "string" && /^[a-z_]{1,32}$/.test(metadata.phase) ? metadata.phase : null;
    const errorCode = typeof metadata.errorCode === "string"
      ? safeRehearsalCode(new Error(metadata.errorCode)) : null;
    history.push({ eventId: row.id, backupId: row.entity_key, occurredAt: row.occurred_at,
      status: row.action === "backup.rehearsal.verified" ? "verified"
        : row.action === "backup.rehearsal.failed" && errorCode !== "BACKUP_REHEARSAL_RESULT_UNCONFIRMED"
          ? "failed" : "unconfirmed",
      provider, phase, errorCode, requestId: row.request_id });
    if (history.length >= 30) break;
  }
  return history;
}
export function taiwanBackupPolicy(time: string): { date: string; gcs: boolean } {
  const value = new Date(Date.parse(time) + 8 * 60 * 60 * 1000);
  storageCheck(Number.isFinite(value.getTime()), "BACKUP_TIME_INVALID");
  return { date: value.toISOString().slice(0, 10), gcs: [0, 3].includes(value.getUTCDay()) };
}
/** Internal orchestration: no restore writes or arbitrary object access. */
export class BackupService {
  constructor(private readonly db: D1Database, private readonly workspace: string, private readonly version: string,
    private readonly providers: Record<ProviderCode, BackupStorageProvider>) {
    storageCheck(workspace.trim() && /^\d+\.\d+\.\d+$/.test(version), "BACKUP_CONFIG_INVALID");
  }
  private audit(id: string, action: string, context: Context, provider?: ProviderCode) {
    return new AuditService(this.db).prepareRecord({ entityType: "backup", entityKey: id, action,
      actorEmployeeId: context.actorMemberId, occurredAt: context.now, requestId: context.requestId,
      metadata: provider ? { provider } : undefined });
  }
  async list(): Promise<BackupHistory> { return loadBackupHistory(this.db, this.workspace, true); }
  private async readObjects(id: string, provider: ProviderCode) {
    storageCheck(BACKUP_ID.test(id), "BACKUP_ID_INVALID");
    const prefix = `cyweb/${id}/`;
    const dataBytes = await this.providers[provider].getObject(prefix + "data.json");
    const manifestBytes = await this.providers[provider].getObject(prefix + "manifest.json");
    storageCheck(dataBytes && manifestBytes, "BACKUP_READBACK_MISSING");
    return { dataBytes, manifestBytes };
  }
  private checkCatalog(row: SetRow & { app_version: string; schema_version: string },
    manifest: Awaited<ReturnType<typeof verifyPortableBackup>>["manifest"]) {
    storageCheck(manifest.backupId === row.backup_id && manifest.createdAtUtc === row.created_at && manifest.dataSha256 === row.data_sha256
      && manifest.dataByteLength === row.data_byte_length && manifest.totalRecordCount === row.total_record_count
      && manifest.appVersion === row.app_version && manifest.schemaVersion === row.schema_version, "BACKUP_CATALOG_MISMATCH");
  }
  private async verifyStage(id: string, provider: ProviderCode, context: Context, lease: string) {
    const row = await this.db.prepare("SELECT * FROM backup_sets WHERE backup_id=? AND workspace_scope=?")
      .bind(id, this.workspace).first<SetRow & { app_version: string; schema_version: string }>();
    storageCheck(row, "BACKUP_SCOPE_OR_ID_INVALID");
    const bundle = await this.readObjects(id, provider);
    const digest = await sha256(bundle.manifestBytes);
    // Pre-upgrade pairs still require full catalog and byte validation.
    const witness = await this.db.prepare(`SELECT json_extract(metadata_json,'$.manifestSha256') AS digest
      FROM audit_events WHERE entity_type='backup' AND entity_key=? AND action='backup.exported' LIMIT 1`)
      .bind(id).first<{ digest: string }>();
    if (witness) storageCheck(witness.digest === digest, "BACKUP_COPY_BYTES_CHANGED");
    const checkpoint = row.total_record_count > 50000 ? await this.db.prepare(`SELECT json_extract(metadata_json,'$.next') AS cursor
      FROM audit_events WHERE entity_type='backup' AND entity_key=? AND action='backup.copy.progress'
      AND json_extract(metadata_json,'$.provider')=? AND json_extract(metadata_json,'$.manifestSha256')=?
      ORDER BY id DESC LIMIT 1`).bind(id, provider, digest).first<{ cursor: number }>() : null;
    const { manifest, next } = await verifyBackupBatch(bundle, this.workspace, checkpoint?.cursor ?? 0);
    this.checkCatalog(row, manifest);
    if (next === null) return true;
    await this.db.batch([
      new AuditService(this.db).prepareRecord({ entityType: "backup", entityKey: id, action: "backup.copy.progress",
        actorEmployeeId: null, occurredAt: context.now, requestId: context.requestId,
        metadata: { provider, manifestSha256: digest, next } },
        { sql: "EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND provider_code=? AND lease_until=?)",
          values: [id, provider, lease] }),
      this.db.prepare(`UPDATE backup_copies SET status_code='pending',lease_until=NULL,last_error_code=NULL,updated_at=?
        WHERE backup_id=? AND provider_code=? AND lease_until=?`).bind(context.now, id, provider, lease),
    ]);
    return false;
  }
  async loadVerified(id: string, onlyProvider?: ProviderCode): Promise<{ bundle: PortableBackup; provider: ProviderCode }> {
    storageCheck(BACKUP_ID.test(id), "BACKUP_ID_INVALID");
    const results = await this.db.batch([
      this.db.prepare("SELECT * FROM backup_sets WHERE backup_id=? AND workspace_scope=?").bind(id, this.workspace),
      this.db.prepare(`SELECT provider_code FROM backup_copies WHERE backup_id=? AND status_code='verified'
        AND EXISTS(SELECT 1 FROM backup_sets WHERE backup_id=? AND workspace_scope=?)`).bind(id, id, this.workspace),
    ]);
    const row = results[0].results[0] as (SetRow & { app_version: string; schema_version: string }) | undefined;
    storageCheck(row, "BACKUP_SCOPE_OR_ID_INVALID");
    for (const provider of onlyProvider ? [onlyProvider] : ["r2", "gcs"] as const) {
      if (!(results[1].results as { provider_code: string }[]).some(copy => copy.provider_code === provider)) continue;
      try {
        const bundle = await this.readObjects(id, provider);
        this.checkCatalog(row, (await verifyPortableBackup(bundle, this.workspace)).manifest);
        return { bundle, provider };
      } catch {}
    }
    throw new Error("BACKUP_NO_VERIFIED_COPY_AVAILABLE");
  }
  async isolatedRecovery(target: D1Database, input: { backupId: string; selectionConfirmation: string;
    targetConfirmation: "isolated_empty_database"; role: string; isActive: boolean; provider?: ProviderCode; targetGeneration?: string }, context: Context): Promise<{ safetyBackupId: string; provider: ProviderCode }> {
    storageCheck(input.role === "SUPER_ADMIN" && input.isActive && context.actorMemberId !== null, "BACKUP_RECOVERY_AUTHORITY_REQUIRED");
    storageCheck(input.selectionConfirmation === input.backupId && input.targetConfirmation === "isolated_empty_database", "BACKUP_RECOVERY_CONFIRMATION_REQUIRED");
    storageCheck(target !== this.db, "BACKUP_RECOVERY_TARGET_NOT_ISOLATED");
    storageCheck(input.provider === undefined || input.provider === "r2" || input.provider === "gcs", "BACKUP_PROVIDER_INVALID");
    let phase = "source_read", safetyBackupId: string | null = null;
    let verifiedProvider: ProviderCode | null = null;
    const audit = new AuditService(this.db);
    const event = (action: string, extra: Record<string, string | null>) => audit.record({
      entityType: "backup", entityKey: input.backupId, action, actorEmployeeId: context.actorMemberId,
      occurredAt: context.now, requestId: context.requestId,
      metadata: { provider: verifiedProvider ?? input.provider ?? null, target: "isolated_empty_database",
        targetGeneration: input.targetGeneration ?? "legacy", safetyBackupId, ...extra },
    });
    try {
      phase = "target_lock";
      storageCheck(!await isRecoveryGenerationConsumed(this.db, this.workspace, input.targetGeneration ?? "legacy"),
        "BACKUP_TARGET_ALREADY_REHEARSED");
      phase = "source_read";
      const selected = await this.loadVerified(input.backupId, input.provider);
      verifiedProvider = selected.provider;
      phase = "target_validation";
      await validateEmptyBackupTarget(target, selected.bundle, this.workspace);
      // The validated source bytes are immutable. Do not create safety backups for an invalid target.
      phase = "safety_backup";
      safetyBackupId = await this.create("pre_restore", { ...context, requestId: `${context.requestId}:safety` });
      storageCheck(safetyBackupId !== input.backupId, "BACKUP_RECOVERY_SAFETY_ID_INVALID");
      await this.loadVerified(safetyBackupId, "r2");
      await this.loadVerified(safetyBackupId, "gcs");
      phase = "audit_start";
      await event("backup.rehearsal.started", { phase: "restore_reconcile" });
      phase = "restore_reconcile";
      await restoreIntoEmptyDatabase(target, selected.bundle, this.workspace);
      phase = "result_record";
      await event("backup.rehearsal.verified", { phase: "completed" });
      return { safetyBackupId, provider: selected.provider };
    } catch (error) {
      const code = phase === "restore_reconcile" ? "BACKUP_ISOLATED_RECOVERY_FAILED"
        : phase === "result_record" ? "BACKUP_REHEARSAL_RESULT_UNCONFIRMED" : safeRehearsalCode(error);
      // No source payload, exception text, Cloudflare credentials or target identifiers are logged.
      console.error("[backup_rehearsal_failure]", JSON.stringify({ requestId: context.requestId, phase, code }));
      try { await event("backup.rehearsal.failed", { phase, errorCode: code }); }
      catch { console.error("[backup_rehearsal_audit_unavailable]", JSON.stringify({ requestId: context.requestId, phase })); }
      throw new Error(code);
    }
  }
  /** `retry`: the scheduled backup's one same-day second attempt, recorded under its own key. */
  async create(kind: "manual" | "scheduled" | "pre_restore", context: Context, attempt?: "retry", staged = false): Promise<string> {
    storageCheck(!staged || kind === "scheduled", "BACKUP_CONFIG_INVALID");
    const policy = taiwanBackupPolicy(context.now), id = crypto.randomUUID();
    const triggerKey = kind === "scheduled" ? `daily:${policy.date}${attempt ? ":retry" : ""}` : `${kind}:${context.requestId}`;
    const claim = await this.db.prepare(`INSERT OR IGNORE INTO backup_sets
      (backup_id,created_at,schema_version,data_sha256,data_byte_length,total_record_count,status_code,
       workspace_scope,app_version,trigger_kind,trigger_key) VALUES (?,?,'0007_retired_entity_ids','pending',0,0,'creating',?,?,?,?)`)
      .bind(id, context.now, this.workspace, this.version, kind, triggerKey).run();
    if (claim.meta.changes === 0) {
      const previous = await this.db.prepare("SELECT backup_id FROM backup_sets WHERE workspace_scope=? AND trigger_key=?")
        .bind(this.workspace, triggerKey).first<{ backup_id: string }>();
      storageCheck(previous, "BACKUP_CLAIM_FAILED"); return previous.backup_id;
    }
    try {
      await this.audit(id, "backup.started", context).run();
      const bundle = await exportPortableBackup(this.db, { workspaceScope: this.workspace, appVersion: this.version }, { backupId: id, createdAtUtc: context.now });
      // The exporter already validated cells, counts and capacity. Re-parse on readback.
      const manifest = staged ? bundle.manifest : (await verifyPortableBackup(bundle, this.workspace)).manifest;
      const both = kind !== "scheduled" || policy.gcs;
      await this.db.batch([
        this.db.prepare("UPDATE backup_sets SET data_sha256=?,data_byte_length=?,total_record_count=? WHERE backup_id=? AND workspace_scope=?")
          .bind(manifest.dataSha256, manifest.dataByteLength, manifest.totalRecordCount, id, this.workspace),
        ...(staged ? [new AuditService(this.db).prepareRecord({
          entityType: "backup", entityKey: id, action: "backup.exported", actorEmployeeId: null,
          occurredAt: context.now, requestId: context.requestId, metadata: { manifestSha256: await sha256(bundle.manifestBytes) },
        })] : []),
        ...(["r2", "gcs"] as const).map(provider => this.db.prepare(`INSERT INTO backup_copies
          (backup_id,provider_code,status_code,object_prefix,updated_at) VALUES (?,?,?,?,?)`)
          .bind(id, provider, provider === "r2" || both ? "pending" : "absent", `cyweb/${id}/`, context.now)),
      ]);
      if (staged) {
        const uploaded = await this.copy(id, "r2", bundle, context, "upload");
        // Keep the original independent fallback on a storage outage.
        if (!uploaded && both) await this.copy(id, "gcs", bundle, context, "upload");
        return id;
      }
      // Each provider verifies the same immutable export independently. An R2
      // outage must still allow the scheduled/manual cross-cloud copy to run.
      await this.copy(id, "r2", bundle, context);
      if (both) await this.copy(id, "gcs", bundle, context);
      await this.retain("r2", id, context);
      if (both) await this.retain("gcs", id, context);
    } catch {
      await this.db.batch([
        this.db.prepare(`UPDATE backup_sets SET status_code='failed' WHERE backup_id=? AND workspace_scope=?
          AND NOT EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND status_code='verified')`).bind(id, this.workspace, id),
        this.audit(id, "backup.failed", context),
      ]);
    }
    return id;
  }
  private async copy(id: string, provider: ProviderCode, bundle: PortableBackup | null, context: Context,
    mode: "inline" | "upload" | "verify" | "replicate" = "inline"): Promise<boolean> {
    const lease = new Date(Date.parse(context.now) + 10 * 60 * 1000).toISOString();
    const claimed = await this.db.prepare(`UPDATE backup_copies SET lease_until=?,
      last_error_code=CASE WHEN lease_until IS NOT NULL THEN 'BACKUP_RETRY_INTERRUPTED' ELSE last_error_code END
      WHERE backup_id=? AND provider_code=?
      AND status_code IN ('pending','failed') AND (lease_until IS NULL OR lease_until<=?)
      AND EXISTS(SELECT 1 FROM backup_sets WHERE backup_id=? AND workspace_scope=?)`)
      .bind(lease, id, provider, context.now, id, this.workspace).run();
    if (!claimed.meta.changes) return false;
    let ok = false, errorCode = "BACKUP_COPY_FAILED";
    try {
      const target = this.providers[provider];
      if (mode === "upload" || (mode === "replicate" && !await target.getObject(`cyweb/${id}/manifest.json`))) {
        const source = bundle ?? (await this.loadVerified(id, "r2")).bundle;
        await uploadBackup(target, id, source);
        await this.db.prepare(`UPDATE backup_copies SET status_code='pending',lease_until=NULL,last_error_code=NULL,updated_at=?
          WHERE backup_id=? AND provider_code=? AND lease_until=?`).bind(context.now, id, provider, lease).run();
        return true;
      }
      if (mode === "inline") {
        storageCheck(bundle, "BACKUP_READBACK_MISSING");
        await storeVerifiedCopy(target, bundle, this.workspace);
      } else if (!await this.verifyStage(id, provider, context, lease)) return false;
      ok = true;
    }
    catch (error) { if (error instanceof Error && COPY_ERROR_CODES.has(error.message)) errorCode = error.message; }
    const result = await this.db.batch([
      new AuditService(this.db).prepareRecord({ entityType: "backup", entityKey: id,
        action: ok ? "backup.copy.verified" : "backup.copy.failed", actorEmployeeId: context.actorMemberId,
        occurredAt: context.now, requestId: context.requestId, metadata: { provider } },
        { sql: "EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND provider_code=? AND lease_until=?)",
          values: [id, provider, lease] }),
      this.db.prepare(`UPDATE backup_copies SET status_code=?,verified_at=?,last_error_code=?,updated_at=?,lease_until=NULL
        WHERE backup_id=? AND provider_code=? AND lease_until=?`)
        .bind(ok ? "verified" : "failed", ok ? context.now : null, ok ? null : errorCode, context.now, id, provider, lease),
      this.db.prepare(`UPDATE backup_sets SET status_code=CASE WHEN EXISTS
        (SELECT 1 FROM backup_copies WHERE backup_id=? AND status_code='verified') THEN 'verified' ELSE 'failed' END
        WHERE backup_id=? AND workspace_scope=? AND EXISTS (SELECT 1 FROM backup_copies WHERE backup_id=? AND provider_code=? AND updated_at=? AND lease_until IS NULL)`).bind(id, id, this.workspace, id, provider, context.now),
    ]);
    return ok && result[1].meta.changes === 1;
  }
  async retry(id: string, context: Context): Promise<void> {
    storageCheck(BACKUP_ID.test(id), "BACKUP_ID_INVALID");
    const row = await this.db.prepare(`SELECT bs.* FROM backup_sets bs JOIN backup_copies bc ON bc.backup_id=bs.backup_id
      WHERE bs.backup_id=? AND bs.workspace_scope=? AND bc.provider_code='r2' AND bc.status_code='verified'`)
      .bind(id, this.workspace).first<SetRow & { app_version: string; schema_version: string }>();
    storageCheck(row, "BACKUP_VERIFIED_SOURCE_REQUIRED");
    const bundle = await this.readObjects(id, "r2");
    this.checkCatalog(row, (await verifyPortableBackup(bundle, this.workspace)).manifest);
    await this.copy(id, "gcs", bundle, context);
    await this.retain("gcs", id, context);
  }
  /** One heavy step per invocation. A killed Worker cannot run catch/finally:
   * recover by reading the original immutable pair after the claim expires. */
  async scheduled(context: Context): Promise<void> {
    const key = `daily:${taiwanBackupPolicy(context.now).date}`;
    const today = await this.db.prepare(`SELECT backup_id,status_code,trigger_key FROM backup_sets
      WHERE workspace_scope=? AND trigger_key IN (?,?) ORDER BY trigger_key DESC LIMIT 1`)
      .bind(this.workspace, key, key + ":retry").first<{ backup_id: string; status_code: string; trigger_key: string }>();
    if (!today) { await this.create("scheduled", context, undefined, true); return; }

    // Includes previous nights. A crash before catalog population leaves no objects to read.
    const stale = new Date(Date.parse(context.now) - 600000).toISOString();
    const orphan = await this.db.prepare(`SELECT backup_id FROM backup_sets s WHERE workspace_scope=? AND trigger_kind='scheduled'
      AND status_code='creating' AND created_at<=? AND NOT EXISTS
      (SELECT 1 FROM backup_copies c WHERE c.backup_id=s.backup_id) ORDER BY created_at LIMIT 1`)
      .bind(this.workspace, stale).first<{ backup_id: string }>();
    if (orphan) {
      await this.db.batch([
        this.db.prepare(`UPDATE backup_sets SET status_code='failed' WHERE backup_id=? AND status_code='creating'
          AND NOT EXISTS (SELECT 1 FROM backup_copies WHERE backup_id=?)`).bind(orphan.backup_id, orphan.backup_id),
        this.audit(orphan.backup_id, "backup.failed", context),
      ]);
      return;
    }
    // A second hard kill during verification must not monopolize all future ticks.
    const pending = await this.db.prepare(`SELECT s.backup_id,c.provider_code,c.lease_until,c.last_error_code FROM backup_sets s
      JOIN backup_copies c USING(backup_id) WHERE s.workspace_scope=? AND s.trigger_kind='scheduled'
      AND c.status_code='pending' AND (c.lease_until IS NULL OR c.lease_until<=?)
      AND (c.provider_code='r2' OR (c.provider_code='gcs' AND EXISTS
        (SELECT 1 FROM backup_copies r WHERE r.backup_id=s.backup_id AND r.provider_code='r2' AND r.status_code='failed')))
      ORDER BY (s.backup_id=?) DESC,s.created_at LIMIT 1`).bind(this.workspace, context.now, today.backup_id)
      .first<{ backup_id: string; provider_code: ProviderCode; lease_until: string | null; last_error_code: string | null }>();
    if (pending) {
      if (pending.lease_until && pending.last_error_code === "BACKUP_RETRY_INTERRUPTED") {
        await this.db.batch([
          this.db.prepare(`UPDATE backup_copies SET status_code='failed',lease_until=NULL,updated_at=?
            WHERE backup_id=? AND provider_code=? AND lease_until=? AND status_code='pending'`)
            .bind(context.now, pending.backup_id, pending.provider_code, pending.lease_until),
          this.db.prepare(`UPDATE backup_sets SET status_code='failed' WHERE backup_id=? AND status_code='creating'
            AND NOT EXISTS (SELECT 1 FROM backup_copies WHERE backup_id=? AND status_code='verified')`)
            .bind(pending.backup_id, pending.backup_id),
          this.audit(pending.backup_id, "backup.copy.failed", context, pending.provider_code),
        ]);
        return;
      }
      if (await this.copy(pending.backup_id, pending.provider_code, null, context, "verify"))
        await this.retain(pending.provider_code, pending.backup_id, context);
      return;
    }
    if (today.status_code === "failed" && today.trigger_key === key) {
      await this.create("scheduled", context, "retry", true);
      return;
    }
    // Only replicate a verified R2 snapshot. Never export live data under an old ID.
    // Rotate errors to the back of the queue, spacing retries by at least ten minutes.
    const gcs = await this.db.prepare(`SELECT s.backup_id FROM backup_sets s JOIN backup_copies c USING(backup_id)
      WHERE s.workspace_scope=? AND c.provider_code='gcs' AND c.status_code IN ('pending','failed')
      AND (c.lease_until IS NULL OR c.lease_until<=?) AND (c.status_code='pending' OR c.updated_at<=?)
      AND EXISTS(SELECT 1 FROM backup_copies r WHERE r.backup_id=s.backup_id AND r.provider_code='r2' AND r.status_code='verified')
      ORDER BY (c.status_code='pending') DESC,(s.backup_id=?) DESC,c.updated_at LIMIT 1`)
      .bind(this.workspace, context.now, stale, today.backup_id).first<{ backup_id: string }>();
    if (gcs) {
      await this.copy(gcs.backup_id, "gcs", null, context, "replicate");
      await this.retain("gcs", gcs.backup_id, context);
    }
  }
  private async retain(provider: ProviderCode, freshId: string, context: Context): Promise<void> {
    // At most one old copy per provider/event. Catalog scope, new verified-copy gate and
    // copy leases protect failed replicas; no bucket-wide delete or business SQL.
    const cutoff = new Date(Date.parse(context.now) - (provider === "r2" ? 30 : 182) * 86400000).toISOString();
    const candidates = await this.db.prepare(`SELECT bc.backup_id FROM backup_copies bc JOIN backup_sets bs ON bs.backup_id=bc.backup_id
      WHERE bs.workspace_scope=? AND bc.provider_code=? AND bc.status_code IN ('verified','deleting') AND bs.created_at<?
      AND EXISTS(SELECT 1 FROM backup_copies f WHERE f.backup_id=? AND f.provider_code=? AND f.status_code='verified')
      AND (bc.lease_until IS NULL OR bc.lease_until<=?)
      AND (?='gcs' OR NOT EXISTS(SELECT 1 FROM backup_copies g WHERE g.backup_id=bc.backup_id
        AND g.provider_code='gcs' AND (g.status_code IN ('pending','failed') OR g.lease_until>?)))
      ORDER BY bs.created_at LIMIT 1`).bind(this.workspace, provider, cutoff, freshId, provider, context.now, provider, context.now)
      .all<{ backup_id: string }>();
    for (const row of candidates.results) {
      const lease = new Date(Date.parse(context.now) + 10 * 60 * 1000).toISOString();
      const claimed = await this.db.prepare(`UPDATE backup_copies SET status_code='deleting',lease_until=?
        WHERE backup_id=? AND provider_code=? AND status_code IN ('verified','deleting')
        AND (lease_until IS NULL OR lease_until<=?)`).bind(lease, row.backup_id, provider, context.now).run();
      if (!claimed.meta.changes) continue;
      let deleted = false;
      try {
        const prefix = `cyweb/${row.backup_id}/`;
        const objects = await this.providers[provider].listObjects(prefix);
        for (const object of objects) await this.providers[provider].deleteObject(object.key, object.versionToken);
        deleted = true;
      } catch {}
      await this.db.batch([
        this.db.prepare(`UPDATE backup_copies SET status_code=?,last_error_code=?,updated_at=?,lease_until=NULL
          WHERE backup_id=? AND provider_code=? AND lease_until=?`)
          .bind(deleted ? "deleted" : "deleting", deleted ? null : "BACKUP_RETENTION_FAILED", context.now, row.backup_id, provider, lease),
        this.db.prepare(`UPDATE backup_sets SET status_code='expired' WHERE backup_id=? AND workspace_scope=?
          AND NOT EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND status_code='verified')`)
          .bind(row.backup_id, this.workspace, row.backup_id),
        this.audit(row.backup_id, deleted ? "backup.retention.deleted" : "backup.retention.failed", context, provider),
      ]);
    }
  }
}
