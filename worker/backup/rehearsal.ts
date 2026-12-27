import { AuditService } from "../audit/audit-service";
import type { RehearsalPhase, RehearsalProgress } from "../../shared/backups";
import { isRecoveryGenerationConsumed, safeRehearsalCode, type BackupContext, type BackupService, type ProviderCode, type SetRow } from "./backup-service";
import { upgradedLegacyData } from "./portable-backup";
import { applyChunks, assertEmptyTarget, clearChunks, finishLoading, loadLegacy, loadPart, reconcileChunks } from "./restore";
import { storageCheck } from "./storage-guard";

/**
 * D1's Free plan stops every write of the whole account after 100,000 written rows a day (00:00 UTC).
 * A rehearsal uses at most this many a day and goes on the next day, so daily work and syncs are never blocked by it.
 */
export const DAILY_WRITE_BUDGET = 60_000;
const STEP_WRITES = 12_000, STEP_LOAD_BYTES = 8 * 1024 * 1024, LEASE_MS = 2 * 60 * 1000, MAX_FAILURES = 5;
interface Row {
  id: string; backup_id: string; provider_code: ProviderCode; target_generation: string; safety_backup_id: string | null;
  phase: RehearsalPhase; parts_done: number; failures: number; write_day: string | null; rows_written: number; resume_after: string | null;
  actor_member_id: number; request_id: string; lease_until: string | null; created_at: string;
}
export interface RehearsalInput { backupId: string; selectionConfirmation: string; targetConfirmation: "isolated_empty_database";
  role: string; isActive: boolean; provider: ProviderCode; targetGeneration: string }

/** Problems that a second try can solve; anything else ends the rehearsal. */
function transient(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return /^BACKUP_GCS_|^BACKUP_READBACK_MISSING$/.test(message) || (!/^BACKUP_/.test(message) && !/constraint/i.test(message));
}

/** Guarded restore into the bound, isolated recovery database, one step per call; never into the live database. */
export class BackupRehearsals {
  constructor(private readonly db: D1Database, private readonly workspace: string, private readonly service: BackupService,
    private readonly dailyWrites = DAILY_WRITE_BUDGET) {}

  private activeRow() {
    return this.db.prepare(`SELECT * FROM backup_rehearsals WHERE workspace_scope=? AND phase NOT IN ('completed','failed')
      ORDER BY created_at DESC LIMIT 1`).bind(this.workspace).first<Row>();
  }
  /** The unfinished rehearsal of this target, for the page to go on with. */
  async active(target: D1Database, generation: string): Promise<(RehearsalProgress & { requestId: string }) | null> {
    const row = await this.activeRow();
    return row && row.target_generation === generation ? { ...await this.progress(target, row), requestId: row.request_id } : null;
  }
  private async progress(target: D1Database, row: Row): Promise<RehearsalProgress> {
    let percent = row.phase === "completed" ? 100 : 0;
    if (row.phase === "load") percent = Math.floor(row.parts_done * 100 / ((await this.service.getSet(row.backup_id)).part_count + 1));
    if (row.phase === "safety_backup" && row.safety_backup_id) {
      const copies = (await this.service.list()).sets.find(set => set.backupId === row.safety_backup_id)?.copies ?? [];
      percent = Math.floor(copies.reduce((sum, copy) => sum + (copy.status === "verified" ? 100 : copy.progress ?? 0), 0) / 2);
    }
    if (row.phase === "apply" || row.phase === "reconcile") {
      const done = row.phase === "apply" ? 1 : 2;
      const count = await target.prepare(`SELECT coalesce(sum(row_count),0) AS total, coalesce(sum(CASE WHEN state>=? THEN row_count END),0) AS done FROM backup_chunks`)
        .bind(done).first<{ total: number; done: number }>();
      percent = count?.total ? Math.floor(count.done * 100 / count.total) : 0;
    }
    return { rehearsalId: row.id, backupId: row.backup_id, provider: row.provider_code, phase: row.phase, percent,
      startedAt: row.created_at, resumeAfter: row.resume_after, safetyBackupId: row.safety_backup_id };
  }
  private event(row: Pick<Row, "backup_id" | "provider_code" | "target_generation" | "safety_backup_id" | "request_id" | "actor_member_id">,
    action: string, now: string, extra: Record<string, string>) {
    return new AuditService(this.db).prepareRecord({ entityType: "backup", entityKey: row.backup_id, action, actorEmployeeId: row.actor_member_id,
      occurredAt: now, requestId: row.request_id, metadata: { provider: row.provider_code, target: "isolated_empty_database",
        targetGeneration: row.target_generation, safetyBackupId: row.safety_backup_id, ...extra } });
  }

  async start(target: D1Database, input: RehearsalInput, context: BackupContext): Promise<RehearsalProgress> {
    storageCheck(input.role === "SUPER_ADMIN" && input.isActive && context.actorMemberId !== null, "BACKUP_RECOVERY_AUTHORITY_REQUIRED");
    storageCheck(input.selectionConfirmation === input.backupId && input.targetConfirmation === "isolated_empty_database", "BACKUP_RECOVERY_CONFIRMATION_REQUIRED");
    storageCheck(target !== this.db, "BACKUP_RECOVERY_TARGET_NOT_ISOLATED");
    storageCheck(input.provider === "r2" || input.provider === "gcs", "BACKUP_PROVIDER_INVALID");
    const row: Row = { id: crypto.randomUUID(), backup_id: input.backupId, provider_code: input.provider, target_generation: input.targetGeneration,
      safety_backup_id: null, phase: "load", parts_done: 0, failures: 0, write_day: null, rows_written: 0, resume_after: null,
      actor_member_id: context.actorMemberId, request_id: context.requestId, lease_until: null, created_at: context.now };
    let phase = "target_lock";
    try {
      const active = await this.activeRow();
      if (active && active.target_generation === input.targetGeneration && (active.phase === "apply" || active.phase === "reconcile"))
        throw new Error("BACKUP_REHEARSAL_IN_PROGRESS");
      storageCheck(!await isRecoveryGenerationConsumed(this.db, this.workspace, input.targetGeneration), "BACKUP_TARGET_ALREADY_REHEARSED");
      phase = "source_read";
      const set = await this.service.requireVerified(input.backupId, input.provider);
      if (set.format_version === 3) await this.service.readManifest(set, input.provider);
      phase = "target_validation";
      await assertEmptyTarget(target);
      await clearChunks(target);
      await this.db.batch([
        // An earlier one that never inserted anything (or whose target is gone) gives way.
        this.db.prepare(`UPDATE backup_rehearsals SET phase='failed',updated_at=? WHERE workspace_scope=? AND phase NOT IN ('completed','failed')`)
          .bind(context.now, this.workspace),
        this.db.prepare(`INSERT INTO backup_rehearsals(id,workspace_scope,backup_id,provider_code,target_generation,phase,actor_member_id,request_id,created_at,updated_at)
          VALUES(?,?,?,?,?,'load',?,?,?,?)`).bind(row.id, this.workspace, row.backup_id, row.provider_code, row.target_generation,
          row.actor_member_id, row.request_id, context.now, context.now),
      ]);
      return await this.progress(target, row);
    } catch (error) { throw await this.report(row, phase, error, context.now); }
  }

  /** Does one step. An interrupted step is safe to call again. */
  async advance(target: D1Database, rehearsalId: string, generation: string, now: string): Promise<RehearsalProgress> {
    storageCheck(target !== this.db, "BACKUP_RECOVERY_TARGET_NOT_ISOLATED");
    const row = await this.db.prepare("SELECT * FROM backup_rehearsals WHERE id=? AND workspace_scope=?").bind(rehearsalId, this.workspace).first<Row>();
    storageCheck(row && row.target_generation === generation, "BACKUP_REHEARSAL_NOT_FOUND");
    storageCheck(row.phase !== "failed", "BACKUP_ISOLATED_RECOVERY_FAILED");
    if (row.phase === "completed" || (row.resume_after && row.resume_after > now)) return this.progress(target, row);
    const day = now.slice(0, 10), lease = new Date(Date.parse(now) + LEASE_MS).toISOString();
    // Counted as failed until it reports otherwise: a killed Worker cannot run catch.
    const claimed = await this.db.prepare(`UPDATE backup_rehearsals SET lease_until=?,failures=failures+1 WHERE id=? AND (lease_until IS NULL OR lease_until<=?)`)
      .bind(lease, row.id, now).run();
    if (!claimed.meta.changes) return this.progress(target, row);
    if (row.write_day !== day) { row.write_day = day; row.rows_written = 0; }
    row.resume_after = null;
    const before = row.phase;
    // Work that is done stays done and counted, whatever happens to the rest of the step.
    const save = async () => {
      const saved = await this.db.prepare(`UPDATE backup_rehearsals SET parts_done=?,write_day=?,rows_written=?,failures=1 WHERE id=? AND lease_until=?`)
        .bind(row.parts_done, row.write_day, row.rows_written, row.id, lease).run();
      storageCheck(saved.meta.changes === 1, "BACKUP_REHEARSAL_IN_PROGRESS");
      row.failures = 0;
    };
    try {
      if (row.failures >= MAX_FAILURES) throw new Error("BACKUP_REHEARSAL_STEP_FAILED");
      const finish = await this.step(target, row, now, save);
      await this.db.batch([...finish, this.db.prepare(`UPDATE backup_rehearsals SET phase=?,parts_done=?,failures=0,write_day=?,rows_written=?,resume_after=?,
        safety_backup_id=?,lease_until=NULL,updated_at=? WHERE id=? AND lease_until=?`)
        .bind(row.phase, row.parts_done, row.write_day, row.rows_written, row.resume_after, row.safety_backup_id, now, row.id, lease)]);
      return await this.progress(target, row);
    } catch (error) {
      if (error instanceof Error && error.message === "BACKUP_REHEARSAL_IN_PROGRESS") throw error;
      if (transient(error) && row.failures + 1 < MAX_FAILURES) {
        console.error("[backup_rehearsal_step_interrupted]", JSON.stringify({ requestId: row.request_id, phase: before, code: safeRehearsalCode(error) }));
        await this.db.prepare(`UPDATE backup_rehearsals SET parts_done=?,write_day=?,rows_written=?,safety_backup_id=?,lease_until=NULL,updated_at=? WHERE id=? AND lease_until=?`)
          .bind(row.parts_done, row.write_day, row.rows_written, row.safety_backup_id, now, row.id, lease).run();
        throw new Error("BACKUP_REHEARSAL_STEP_INTERRUPTED");
      }
      const reported = await this.report(row, before, error, now);
      await this.db.prepare("UPDATE backup_rehearsals SET phase='failed',lease_until=NULL,updated_at=? WHERE id=?").bind(now, row.id).run();
      // The copy of the backup is of no more use there; rows already inserted stay for a look, and the target stays locked.
      await clearChunks(target).catch(() => {});
      throw reported;
    }
  }
  /** Changes `row`; returns what must be written together with it. */
  private async step(target: D1Database, row: Row, now: string, save: () => Promise<void>): Promise<D1PreparedStatement[]> {
    const context: BackupContext = { now, actorMemberId: row.actor_member_id, requestId: `${row.request_id}:safety` };
    if (row.phase === "load") {
      if (await this.load(target, row, await this.service.requireVerified(row.backup_id, row.provider_code), save)) row.phase = "safety_backup";
      return [];
    }
    if (row.phase === "safety_backup") {
      // The live database is backed up to both clouds before anything is restored anywhere.
      if (!row.safety_backup_id) { row.safety_backup_id = await this.service.create("pre_restore", context); return []; }
      if (!await this.service.advance(row.safety_backup_id, context)) return [];
      await this.service.requireVerified(row.safety_backup_id, "r2");
      await this.service.requireVerified(row.safety_backup_id, "gcs");
      await assertEmptyTarget(target);
      row.phase = "apply";
      return [this.event(row, "backup.rehearsal.started", now, { phase: "restore_reconcile" })];
    }
    if (row.phase === "apply") {
      const left = this.dailyWrites - row.rows_written;
      if (left <= 0) {
        row.resume_after = new Date(Date.parse(`${row.write_day}T00:00:00.000Z`) + 86400000).toISOString();
        return [];
      }
      const done = await applyChunks(target, row.backup_id, Math.min(left, STEP_WRITES), async written => { row.rows_written += written; await save(); });
      if (done) row.phase = "reconcile";
      return [];
    }
    if (!await reconcileChunks(target, row.backup_id, async written => { row.rows_written += written; await save(); })) return [];
    await clearChunks(target);
    row.phase = "completed";
    return [this.event(row, "backup.rehearsal.verified", now, { phase: "completed" })];
  }
  private async load(target: D1Database, row: Row, set: SetRow, save: () => Promise<void>): Promise<boolean> {
    if (set.format_version !== 3) {
      // Older one-file backups go through the Worker whole, as they always did.
      const bundle = await this.service.readLegacy(set, row.provider_code);
      await loadLegacy(target, row.backup_id, await upgradedLegacyData(bundle, this.workspace));
      await finishLoading(target, null, row.backup_id);
      return true;
    }
    const manifest = await this.service.readManifest(set, row.provider_code);
    if (row.parts_done === 0) await clearChunks(target);
    for (let bytes = 0; row.parts_done < manifest.parts.length;) {
      if (bytes >= STEP_LOAD_BYTES) return false;
      const part = await this.service.readPart(row.backup_id, row.provider_code, manifest.parts[row.parts_done]);
      row.rows_written += await loadPart(target, manifest, row.parts_done, part);
      bytes += part.byteLength;
      row.parts_done++;
      await save();
    }
    try { await finishLoading(target, manifest, row.backup_id); }
    catch (error) { row.parts_done = 0; throw error; }
    return true;
  }
  /** Audit and log with a public-safe code only: no source payload, exception text, credentials or target identifiers. */
  private async report(row: Row, phase: string, error: unknown, now: string): Promise<Error> {
    const code = phase === "apply" || phase === "reconcile" ? "BACKUP_ISOLATED_RECOVERY_FAILED" : safeRehearsalCode(error);
    console.error("[backup_rehearsal_failure]", JSON.stringify({ requestId: row.request_id, phase, code }));
    try { await this.event(row, "backup.rehearsal.failed", now, { phase, errorCode: code }).run(); }
    catch { console.error("[backup_rehearsal_audit_unavailable]", JSON.stringify({ requestId: row.request_id, phase })); }
    return new Error(code);
  }
}
