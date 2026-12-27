import { AuditService } from "../audit/audit-service";
import { quarterlyRehearsalReminder, type QuarterlyRehearsalReminder } from "../../shared/backup-quarterly";
import { BACKUP_REHEARSAL_ERROR_MESSAGES, type BackupHistory, type BackupProvider, type BackupRehearsalHistoryEntry } from "../../shared/backups";
import { decoder, encoder, sha256, verifyPortableBackup, type BackupStorageProvider, type PortableBackup } from "./portable-backup";
import { manifestBytes, parsePartsManifest, readStagedPart, stageSnapshot, type BackupPart, type PartsManifest } from "./snapshot";
import { BACKUP_ID, storageCheck } from "./storage-guard";

export type ProviderCode = "r2" | "gcs";
const COPY_ERROR_CODES = new Set(["BACKUP_GCS_AUTH_FAILED", "BACKUP_GCS_REQUEST_FAILED", "BACKUP_GCS_UPLOAD_DENIED",
  "BACKUP_GCS_UPLOAD_BILLING_REQUIRED", "BACKUP_GCS_BUCKET_UNAVAILABLE", "BACKUP_GCS_UPLOAD_FAILED", "BACKUP_GCS_READ_FAILED",
  "BACKUP_READBACK_MISSING", "BACKUP_COPY_BYTES_CHANGED", "BACKUP_STORAGE_COLLISION", "BACKUP_STORAGE_CAPACITY_EXCEEDED"]);
/** Work of one invocation: an uploaded byte counts twice (D1 read, digest, upload), a verified byte once. */
const STEP_BYTES = 16 * 1024 * 1024;
const LEASE_MS = 10 * 60 * 1000;
export interface BackupContext { now: string; actorMemberId: number | null; requestId: string }
type Context = BackupContext;
export interface SetRow { backup_id: string; created_at: string; app_version: string; schema_version: string; data_sha256: string; data_byte_length: number;
  total_record_count: number; status_code: string; format_version: number; part_count: number; manifest_json: string | null }
interface CopyRow { provider_code: ProviderCode; status_code: string; lease_until: string | null; last_error_code: string | null; uploaded_parts: number; verified_parts: number }
/** What a copy must contain: the files in order, then manifest.json. */
interface CopyPlan { parts: { name: string; byteLength: number | null; sha256: string | null }[]; read: (index: number) => Promise<Uint8Array>;
  manifest: PartsManifest | null; manifestBytes: () => Uint8Array; manifestSha256: () => string }
export async function loadBackupHistory(db: D1Database, workspace: string, configured: boolean): Promise<BackupHistory> {
  const results = await db.batch([
    db.prepare(`SELECT backup_id, created_at, app_version, schema_version, data_sha256,
      data_byte_length, total_record_count, status_code, trigger_kind, part_count FROM backup_sets
      WHERE workspace_scope=? ORDER BY created_at DESC, backup_id DESC LIMIT 50`).bind(workspace),
    db.prepare(`SELECT backup_id, provider_code, status_code, verified_at, last_error_code, lease_until, uploaded_parts, verified_parts
      FROM backup_copies WHERE backup_id IN (SELECT backup_id FROM backup_sets WHERE workspace_scope=?
      ORDER BY created_at DESC, backup_id DESC LIMIT 50) ORDER BY backup_id, provider_code`).bind(workspace),
  ]);
  const copies = results[1].results as { backup_id: string; provider_code: BackupProvider; status_code: string;
    verified_at: string | null; last_error_code: string | null; lease_until: string | null; uploaded_parts: number; verified_parts: number }[];
  return { configured, sets: (results[0].results as (SetRow & { trigger_kind: string })[]).map(row => {
    const children = copies.filter(copy => copy.backup_id === row.backup_id);
    return { backupId: row.backup_id, createdAt: row.created_at, appVersion: row.app_version, schemaVersion: row.schema_version,
      dataSha256: row.data_sha256, byteLength: row.data_byte_length, recordCount: row.total_record_count,
      status: row.status_code, triggerKind: row.trigger_kind,
      copies: children.map(copy => ({ provider: copy.provider_code, status: copy.status_code, verifiedAt: copy.verified_at, errorCode: copy.last_error_code,
        progress: copy.status_code === "pending" ? Math.floor((copy.uploaded_parts + copy.verified_parts) * 100 / (2 * (row.part_count + 1))) : null })),
      inProgress: configured && children.some(copy => copy.status_code === "pending"),
      canRetry: configured && children.some(copy => copy.provider_code === "r2" && copy.status_code === "verified")
        && children.some(copy => copy.provider_code === "gcs" && copy.status_code === "failed"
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
  if (local.getUTCHours() * 60 + local.getUTCMinutes() < 360) local.setUTCDate(local.getUTCDate() - 1);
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
export function safeRehearsalCode(error: unknown): string {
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
/** Recent Super Admin-only recovery attempts, read from the existing Audit Core. `active`: the unfinished one, shown on its own. */
export async function loadBackupRehearsals(db: D1Database, workspace: string, active: string | null = null): Promise<BackupRehearsalHistoryEntry[]> {
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const rows = await db.prepare(`SELECT ae.id, ae.entity_key, ae.action, ae.occurred_at, ae.request_id, ae.metadata_json
    FROM audit_events ae JOIN backup_sets bs ON bs.backup_id=ae.entity_key AND bs.workspace_scope=?
    WHERE ae.entity_type='backup' AND ae.action IN
      ('backup.rehearsal.started','backup.rehearsal.verified','backup.rehearsal.failed')
      AND ae.occurred_at>=?
    ORDER BY ae.occurred_at DESC, ae.id DESC LIMIT 100`).bind(workspace, since).all<{
    id: number; entity_key: string; action: string; occurred_at: string; request_id: string | null; metadata_json: string | null;
  }>();
  const seen = new Set<string>(active ? [active] : []), history: BackupRehearsalHistoryEntry[] = [];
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
/** Backup orchestration. Every call does one bounded step and saves its progress, so any later call can continue. */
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
  async getSet(id: string): Promise<SetRow> {
    storageCheck(BACKUP_ID.test(id), "BACKUP_ID_INVALID");
    const row = await this.db.prepare("SELECT * FROM backup_sets WHERE backup_id=? AND workspace_scope=?").bind(id, this.workspace).first<SetRow>();
    storageCheck(row, "BACKUP_SCOPE_OR_ID_INVALID");
    return row;
  }
  private async readObject(id: string, provider: ProviderCode, name: string): Promise<Uint8Array> {
    const bytes = await this.providers[provider].getObject(`cyweb/${id}/${name}`);
    storageCheck(bytes, "BACKUP_READBACK_MISSING");
    return bytes;
  }
  /** manifest.json of a split backup, bound to the catalog by its digest and fields. */
  async readManifest(row: SetRow, provider: ProviderCode): Promise<PartsManifest> {
    const bytes = await this.readObject(row.backup_id, provider, "manifest.json");
    storageCheck(await sha256(bytes) === row.data_sha256, "BACKUP_COPY_BYTES_CHANGED");
    const manifest = parsePartsManifest(bytes, this.workspace);
    storageCheck(manifest.backupId === row.backup_id && manifest.createdAtUtc === row.created_at && manifest.appVersion === row.app_version
      && manifest.schemaVersion === row.schema_version && manifest.totalRecordCount === row.total_record_count
      && manifest.parts.length === row.part_count && manifest.parts.reduce((sum, part) => sum + part.byteLength!, 0) === row.data_byte_length,
      "BACKUP_CATALOG_MISMATCH");
    return manifest;
  }
  async readPart(id: string, provider: ProviderCode, part: Pick<BackupPart, "name" | "byteLength" | "sha256">): Promise<Uint8Array> {
    const bytes = await this.readObject(id, provider, part.name);
    storageCheck(bytes.byteLength === part.byteLength && await sha256(bytes) === part.sha256, "BACKUP_COPY_BYTES_CHANGED");
    return bytes;
  }
  /** A one-file backup from before V0.34.32, fully checked. These expire after 30 days on R2 and 182 days on GCS. */
  async readLegacy(row: SetRow, provider: ProviderCode): Promise<PortableBackup> {
    const bundle = { dataBytes: await this.readObject(row.backup_id, provider, "data.json"), manifestBytes: await this.readObject(row.backup_id, provider, "manifest.json") };
    const { manifest } = await verifyPortableBackup(bundle, this.workspace);
    storageCheck(manifest.backupId === row.backup_id && manifest.createdAtUtc === row.created_at && manifest.dataSha256 === row.data_sha256
      && manifest.dataByteLength === row.data_byte_length && manifest.totalRecordCount === row.total_record_count
      && manifest.appVersion === row.app_version && manifest.schemaVersion === row.schema_version, "BACKUP_CATALOG_MISMATCH");
    return bundle;
  }
  async requireVerified(id: string, provider: ProviderCode): Promise<SetRow> {
    const row = await this.getSet(id);
    storageCheck((await this.copies(id)).some(copy => copy.provider_code === provider && copy.status_code === "verified"), "BACKUP_NO_VERIFIED_COPY_AVAILABLE");
    return row;
  }
  private async copies(id: string): Promise<CopyRow[]> {
    return (await this.db.prepare(`SELECT provider_code,status_code,lease_until,last_error_code,uploaded_parts,verified_parts
      FROM backup_copies WHERE backup_id=? ORDER BY provider_code DESC`).bind(id).all<CopyRow>()).results;
  }
  /** Takes the snapshot and does the first step of the first copy. `retry`: the scheduled backup's one same-day second attempt, under its own key. */
  async create(kind: "manual" | "scheduled" | "pre_restore", context: Context, attempt?: "retry"): Promise<string> {
    const policy = taiwanBackupPolicy(context.now), id = crypto.randomUUID();
    const triggerKey = kind === "scheduled" ? `daily:${policy.date}${attempt ? ":retry" : ""}` : `${kind}:${context.requestId}`;
    const claim = await this.db.prepare(`INSERT OR IGNORE INTO backup_sets
      (backup_id,created_at,schema_version,data_sha256,data_byte_length,total_record_count,status_code,
       workspace_scope,app_version,trigger_kind,trigger_key,format_version) VALUES (?,?,'0007_retired_entity_ids','pending',0,0,'creating',?,?,?,?,3)`)
      .bind(id, context.now, this.workspace, this.version, kind, triggerKey).run();
    if (claim.meta.changes === 0) {
      const previous = await this.db.prepare("SELECT backup_id FROM backup_sets WHERE workspace_scope=? AND trigger_key=?")
        .bind(this.workspace, triggerKey).first<{ backup_id: string }>();
      storageCheck(previous, "BACKUP_CLAIM_FAILED"); return previous.backup_id;
    }
    try {
      await this.audit(id, "backup.started", context).run();
      await this.dropOldStaging(context);
      const manifest = await stageSnapshot(this.db, { workspaceScope: this.workspace, appVersion: this.version }, { backupId: id, createdAtUtc: context.now });
      const both = kind !== "scheduled" || policy.gcs;
      await this.db.batch([
        this.db.prepare("UPDATE backup_sets SET manifest_json=?,part_count=?,total_record_count=? WHERE backup_id=? AND workspace_scope=?")
          .bind(JSON.stringify(manifest), manifest.parts.length, manifest.totalRecordCount, id, this.workspace),
        ...(["r2", "gcs"] as const).map(provider => this.db.prepare(`INSERT INTO backup_copies
          (backup_id,provider_code,status_code,object_prefix,updated_at) VALUES (?,?,?,?,?)`)
          .bind(id, provider, provider === "r2" || both ? "pending" : "absent", `cyweb/${id}/`, context.now)),
      ]);
    } catch (error) {
      const code = error instanceof Error && /^BACKUP_[A-Z_]+$/.test(error.message) ? error.message : "BACKUP_SNAPSHOT_FAILED";
      console.error("[backup_snapshot_failure]", JSON.stringify({ requestId: context.requestId, code }));
      await this.db.batch([
        this.db.prepare("DELETE FROM backup_chunks WHERE backup_id=?").bind(id),
        this.db.prepare("UPDATE backup_sets SET status_code='failed',manifest_json=NULL WHERE backup_id=? AND workspace_scope=?").bind(id, this.workspace),
        this.audit(id, "backup.failed", context),
      ]);
      return id;
    }
    await this.advance(id, context);
    return id;
  }
  /** Staged data of finished backups, or of one that got nowhere for a day. A copy still waiting can read from the other verified copy. */
  private async dropOldStaging(context: Context): Promise<void> {
    const old = `SELECT s.backup_id FROM backup_sets s WHERE s.backup_id IN (SELECT DISTINCT backup_id FROM backup_chunks)
      AND (s.created_at<=? OR (s.status_code<>'creating' AND NOT EXISTS(SELECT 1 FROM backup_copies p WHERE p.backup_id=s.backup_id AND p.status_code='pending')))`;
    const day = new Date(Date.parse(context.now) - 86400000).toISOString();
    const stale = (await this.db.prepare(old).bind(day).all<{ backup_id: string }>()).results.map(row => row.backup_id);
    if (!stale.length) return;
    const ids = JSON.stringify(stale), among = "backup_id IN (SELECT value FROM json_each(?))";
    await this.db.batch([
      this.db.prepare(`UPDATE backup_copies SET status_code='failed',last_error_code='BACKUP_COPY_FAILED',lease_until=NULL,updated_at=? WHERE ${among}
        AND status_code='pending' AND NOT EXISTS(SELECT 1 FROM backup_copies v WHERE v.backup_id=backup_copies.backup_id AND v.status_code='verified')`).bind(context.now, ids),
      this.db.prepare(`UPDATE backup_sets SET status_code='failed' WHERE ${among} AND status_code='creating'
        AND NOT EXISTS(SELECT 1 FROM backup_copies v WHERE v.backup_id=backup_sets.backup_id AND v.status_code='verified')`).bind(ids),
      this.db.prepare(`UPDATE backup_sets SET manifest_json=NULL WHERE ${among}`).bind(ids),
      this.db.prepare(`DELETE FROM backup_chunks WHERE ${among}`).bind(ids),
    ]);
  }
  /** Where a copy's bytes come from: the staged snapshot, or else the other provider's verified copy. Never a new export under an old ID. */
  private async plan(row: SetRow, provider: ProviderCode, copies: CopyRow[]): Promise<CopyPlan> {
    const id = row.backup_id;
    if (row.format_version === 3 && row.manifest_json) {
      const manifest = JSON.parse(row.manifest_json) as PartsManifest;
      return { manifest, parts: manifest.parts, read: index => readStagedPart(this.db, id, manifest.parts[index]),
        manifestBytes: () => manifestBytes(manifest), manifestSha256: () => row.data_sha256 };
    }
    const other = copies.find(copy => copy.provider_code !== provider && copy.status_code === "verified")?.provider_code;
    if (row.format_version === 3) {
      storageCheck(other, "BACKUP_NO_VERIFIED_COPY_AVAILABLE");
      const manifest = await this.readManifest(row, other);
      return { manifest, parts: manifest.parts, read: index => this.readPart(id, other, manifest.parts[index]),
        manifestBytes: () => manifestBytes(manifest), manifestSha256: () => row.data_sha256 };
    }
    // One-file backup made before V0.34.32 whose second copy is still missing.
    const source = other ?? provider, data = { name: "data.json", byteLength: row.data_byte_length, sha256: row.data_sha256 };
    const bytes = await this.readObject(id, source, "manifest.json"), digest = await sha256(bytes);
    const witness = await this.db.prepare(`SELECT json_extract(metadata_json,'$.manifestSha256') AS digest
      FROM audit_events WHERE entity_type='backup' AND entity_key=? AND action='backup.exported' LIMIT 1`).bind(id).first<{ digest: string }>();
    storageCheck(!witness || witness.digest === digest, "BACKUP_COPY_BYTES_CHANGED");
    const named = JSON.parse(decoder.decode(bytes)) as { backupId?: string; dataSha256?: string };
    storageCheck(named.backupId === id && named.dataSha256 === row.data_sha256, "BACKUP_CATALOG_MISMATCH");
    return { manifest: null, parts: [data], read: () => this.readPart(id, source, data), manifestBytes: () => bytes, manifestSha256: () => digest };
  }
  /**
   * One step of whichever copy is next (R2 first, then GCS): upload some files, or read some back and compare digests.
   * A killed Worker cannot run catch/finally: progress is saved per file, and the claim expires after ten minutes.
   * Returns true when no copy of this backup is waiting any more.
   */
  async advance(id: string, context: Context): Promise<boolean> {
    const row = await this.getSet(id), copies = await this.copies(id), next = copies.find(copy => copy.status_code === "pending");
    if (!next) return true;
    if (next.lease_until && next.lease_until > context.now) return false;
    const provider = next.provider_code, interrupted = !!next.lease_until;
    // Cut off twice in a row, the second time with a single file: stop, so it cannot hold up every later run.
    if (interrupted && next.last_error_code === "BACKUP_RETRY_INTERRUPTED")
      return this.settle(id, provider, next.lease_until!, context, "BACKUP_RETRY_INTERRUPTED");
    const lease = new Date(Date.parse(context.now) + LEASE_MS).toISOString();
    const claimed = await this.db.prepare(`UPDATE backup_copies SET lease_until=?,last_error_code=? WHERE backup_id=? AND provider_code=?
      AND status_code='pending' AND lease_until IS ?`)
      .bind(lease, interrupted ? "BACKUP_RETRY_INTERRUPTED" : next.last_error_code, id, provider, next.lease_until).run();
    if (!claimed.meta.changes) return false;
    const target = this.providers[provider], budget = interrupted ? 1 : STEP_BYTES;
    let uploaded = next.uploaded_parts, verified = next.verified_parts, spent = 0;
    try {
      const plan = await this.plan(row, provider, copies), total = plan.parts.length + 1;
      if (row.format_version !== 3 && !uploaded && await target.getObject(`cyweb/${id}/manifest.json`)) uploaded = total;
      const save = async (extra: D1PreparedStatement[] = []) => {
        const results = await this.db.batch([...extra, this.db.prepare(`UPDATE backup_copies SET uploaded_parts=?,verified_parts=?,updated_at=?
          WHERE backup_id=? AND provider_code=? AND lease_until=?`).bind(uploaded, verified, context.now, id, provider, lease)]);
        storageCheck(results[results.length - 1].meta.changes === 1, "BACKUP_LEASE_LOST");
      };
      while (uploaded < total && spent < budget) {
        if (uploaded === total - 1) {
          // Last, so a copy with a manifest always has every file.
          await target.putObject(`cyweb/${id}/manifest.json`, plan.manifestBytes());
          uploaded++; await save(); break;
        }
        const part = plan.parts[uploaded], bytes = await plan.read(uploaded), digest = await sha256(bytes);
        const extra: D1PreparedStatement[] = [];
        if (part.sha256 === null) {
          part.sha256 = digest; part.byteLength = bytes.byteLength;
          const manifest = plan.manifest!, json = decoder.decode(manifestBytes(manifest)), complete = manifest.parts.every(item => item.sha256);
          if (complete) {
            // Checked as a restore would check it, before anything can count as a backup. Its digest stands for every file.
            parsePartsManifest(encoder.encode(json), this.workspace);
            row.data_sha256 = await sha256(encoder.encode(json));
            row.data_byte_length = manifest.parts.reduce((sum, item) => sum + item.byteLength!, 0);
          }
          extra.push(this.db.prepare("UPDATE backup_sets SET manifest_json=?,data_sha256=?,data_byte_length=? WHERE backup_id=? AND workspace_scope=?")
            .bind(json, row.data_sha256, row.data_byte_length, id, this.workspace));
        } else storageCheck(digest === part.sha256 && bytes.byteLength === part.byteLength, "BACKUP_COPY_BYTES_CHANGED");
        await target.putObject(`cyweb/${id}/${part.name}`, bytes);
        uploaded++; spent += 2 * bytes.byteLength;
        await save(extra);
      }
      while (uploaded === total && verified < total && spent < budget) {
        if (verified === total - 1) {
          storageCheck(await sha256(await this.readObject(id, provider, "manifest.json")) === plan.manifestSha256(), "BACKUP_COPY_BYTES_CHANGED");
        } else spent += (await this.readPart(id, provider, plan.parts[verified])).byteLength;
        verified++;
        await save();
      }
      if (verified < total) {
        await this.db.prepare(`UPDATE backup_copies SET lease_until=NULL,last_error_code=NULL WHERE backup_id=? AND provider_code=? AND lease_until=?`)
          .bind(id, provider, lease).run();
        return false;
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "BACKUP_LEASE_LOST") return false;
      return this.settle(id, provider, lease, context, COPY_ERROR_CODES.has(code) ? code : "BACKUP_COPY_FAILED");
    }
    return this.settle(id, provider, lease, context, null);
  }
  /** Records a copy's result. Returns true when no other copy is waiting; the staged snapshot is then no longer needed. */
  private async settle(id: string, provider: ProviderCode, lease: string, context: Context, errorCode: string | null): Promise<boolean> {
    const verified = "EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND status_code='verified')";
    const waiting = "EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND status_code='pending')";
    const result = await this.db.batch([
      new AuditService(this.db).prepareRecord({ entityType: "backup", entityKey: id,
        action: errorCode ? "backup.copy.failed" : "backup.copy.verified", actorEmployeeId: context.actorMemberId,
        occurredAt: context.now, requestId: context.requestId, metadata: { provider } },
        { sql: "EXISTS(SELECT 1 FROM backup_copies WHERE backup_id=? AND provider_code=? AND lease_until=?)", values: [id, provider, lease] }),
      this.db.prepare(`UPDATE backup_copies SET status_code=?,verified_at=?,last_error_code=?,updated_at=?,lease_until=NULL
        WHERE backup_id=? AND provider_code=? AND lease_until=?`)
        .bind(errorCode ? "failed" : "verified", errorCode ? null : context.now, errorCode, context.now, id, provider, lease),
      this.db.prepare(`UPDATE backup_sets SET status_code=CASE WHEN ${verified} THEN 'verified' WHEN ${waiting} THEN 'creating' ELSE 'failed' END,
        manifest_json=CASE WHEN ${waiting} THEN manifest_json END WHERE backup_id=? AND workspace_scope=?`).bind(id, id, id, id, this.workspace),
      this.db.prepare(`DELETE FROM backup_chunks WHERE backup_id=? AND NOT ${waiting}`).bind(id, id),
      this.db.prepare(`SELECT ${waiting} AS waiting`).bind(id),
    ]);
    if (!errorCode && result[1].meta.changes === 1) await this.retain(provider, id, context);
    return !(result[4].results[0] as { waiting: number }).waiting;
  }
  /** Tries the failed second copy again, from the verified R2 copy. */
  async retry(id: string, context: Context): Promise<void> {
    await this.requireVerified(id, "r2");
    await this.requeue(id, context);
    await this.advance(id, context);
  }
  private async requeue(id: string, context: Context): Promise<void> {
    await this.db.prepare(`UPDATE backup_copies SET status_code='pending',uploaded_parts=0,verified_parts=0,lease_until=NULL,updated_at=?
      WHERE backup_id=? AND provider_code='gcs' AND status_code='failed' AND (lease_until IS NULL OR lease_until<=?)`).bind(context.now, id, context.now).run();
  }
  /** One step per cron tick. */
  async scheduled(context: Context): Promise<void> {
    const key = `daily:${taiwanBackupPolicy(context.now).date}`;
    const today = await this.db.prepare(`SELECT backup_id,status_code,trigger_key FROM backup_sets
      WHERE workspace_scope=? AND trigger_key IN (?,?) ORDER BY trigger_key DESC LIMIT 1`)
      .bind(this.workspace, key, key + ":retry").first<{ backup_id: string; status_code: string; trigger_key: string }>();
    if (!today) { await this.create("scheduled", context); return; }

    // Includes previous nights. A crash before the copies were listed leaves nothing to continue.
    const stale = new Date(Date.parse(context.now) - LEASE_MS).toISOString();
    const orphan = await this.db.prepare(`SELECT backup_id FROM backup_sets s WHERE workspace_scope=?
      AND status_code='creating' AND created_at<=? AND NOT EXISTS
      (SELECT 1 FROM backup_copies c WHERE c.backup_id=s.backup_id) ORDER BY created_at LIMIT 1`)
      .bind(this.workspace, stale).first<{ backup_id: string }>();
    if (orphan) {
      await this.db.batch([
        this.db.prepare(`UPDATE backup_sets SET status_code='failed' WHERE backup_id=? AND status_code='creating'
          AND NOT EXISTS (SELECT 1 FROM backup_copies WHERE backup_id=?)`).bind(orphan.backup_id, orphan.backup_id),
        this.db.prepare("DELETE FROM backup_chunks WHERE backup_id=? AND NOT EXISTS (SELECT 1 FROM backup_copies WHERE backup_id=?)")
          .bind(orphan.backup_id, orphan.backup_id),
        this.audit(orphan.backup_id, "backup.failed", context),
      ]);
      return;
    }
    // Any backup with a copy still waiting, tonight's first. A manual one whose page was closed is finished here too.
    const pending = await this.db.prepare(`SELECT s.backup_id FROM backup_sets s JOIN backup_copies c USING(backup_id)
      WHERE s.workspace_scope=? AND c.status_code='pending' AND (c.lease_until IS NULL OR c.lease_until<=?)
      AND (c.provider_code='r2' OR NOT EXISTS (SELECT 1 FROM backup_copies r WHERE r.backup_id=s.backup_id AND r.provider_code='r2' AND r.status_code='pending'))
      ORDER BY (s.backup_id=?) DESC,s.created_at LIMIT 1`).bind(this.workspace, context.now, today.backup_id).first<{ backup_id: string }>();
    if (pending) { await this.advance(pending.backup_id, context); return; }
    if (today.status_code === "failed" && today.trigger_key === key) { await this.create("scheduled", context, "retry"); return; }
    // Failed second copies, oldest attempt first, at least ten minutes apart.
    const failed = await this.db.prepare(`SELECT s.backup_id FROM backup_sets s JOIN backup_copies c USING(backup_id)
      WHERE s.workspace_scope=? AND c.provider_code='gcs' AND c.status_code='failed'
      AND (c.lease_until IS NULL OR c.lease_until<=?) AND c.updated_at<=?
      AND EXISTS(SELECT 1 FROM backup_copies r WHERE r.backup_id=s.backup_id AND r.provider_code='r2' AND r.status_code='verified')
      ORDER BY (s.backup_id=?) DESC,c.updated_at LIMIT 1`)
      .bind(this.workspace, context.now, stale, today.backup_id).first<{ backup_id: string }>();
    if (failed) await this.retry(failed.backup_id, context);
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
