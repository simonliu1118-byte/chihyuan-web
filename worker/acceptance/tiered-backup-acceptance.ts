import { BackupService, taiwanBackupPolicy, type BackupContext } from "../backup/backup-service";
import { R2BackupProvider } from "../backup/r2-provider";
import type { BackupStorageProvider } from "../backup/portable-backup";
function assert(value: unknown, code: string): asserts value { if (!value) throw new Error(code); }
/** Every step of one backup, as the page and the nightly runs take them. */
export async function finish(service: BackupService, id: string, context: BackupContext): Promise<string> {
  for (let step = 0; step < 50; step++) if (await service.advance(id, context)) return id;
  throw new Error("ACCEPT_BACKUP_NEVER_FINISHED");
}
const same = (a: Uint8Array | null | undefined, b: Uint8Array | null | undefined) => !!a && !!b && a.length === b.length && a.every((value, i) => value === b[i]);
/** On the real local D1 and R2: snapshot, both copies, repeats, retention. scripts/backup-stages.test.mjs has the fault cases. */
export async function acceptTieredBackup(db: D1Database, bucket: R2Bucket): Promise<void> {
  const r2 = new R2BackupProvider(bucket), objects = new Map<string, Uint8Array>();
  let fail = true, failureCode = "Synthetic private provider detail";
  const gcs: BackupStorageProvider = {
    async putObject(key, bytes) { if (fail) throw new Error(failureCode); objects.set(key, bytes.slice()); },
    async getObject(key) { return objects.get(key)?.slice() ?? null; },
    async listObjects(prefix) { return [...objects].filter(([key]) => key.startsWith(prefix)).map(([key, bytes]) => ({ key, byteSize: bytes.length, versionToken: "synthetic" })); },
    async deleteObject(key) { objects.delete(key); },
  };
  const scope = "acceptance-workspace", service = new BackupService(db, scope, "0.7.2", { r2, gcs });
  const create = async (on: BackupService, kind: "manual" | "scheduled" | "pre_restore", at: BackupContext) => finish(on, await on.create(kind, at), at);
  const entry = async (id: string, on = service) => (await on.list()).sets.find(row => row.backupId === id);
  const context = { now: "2026-03-01T19:30:00.000Z", actorMemberId: null, requestId: "synthetic-backup-old" };
  assert(!taiwanBackupPolicy(context.now).gcs && taiwanBackupPolicy(context.now).date === "2026-03-02", "ACCEPT_BACKUP_TAIWAN_DAY");
  assert(taiwanBackupPolicy("2026-03-03T19:30:00.000Z").gcs, "ACCEPT_BACKUP_WEDNESDAY");
  assert(taiwanBackupPolicy("2026-03-07T19:30:00.000Z").gcs, "ACCEPT_BACKUP_SUNDAY");
  const oldId = await create(service, "manual", context);
  const partial = await entry(oldId);
  assert(partial?.copies.length === 2 && partial.canRetry && partial.status === "verified"
    && partial.copies.find(copy => copy.provider === "r2")?.status === "verified", "ACCEPT_BACKUP_GROUPED_PARTIAL_HISTORY");
  assert(partial.copies.find(copy => copy.provider === "gcs")?.errorCode === "BACKUP_COPY_FAILED", "ACCEPT_BACKUP_PROVIDER_DETAIL_LEAKED");
  failureCode = "BACKUP_GCS_UPLOAD_DENIED";
  await service.retry(oldId, { ...context, requestId: "synthetic-diagnostic-retry" });
  assert((await entry(oldId))?.copies.find(copy => copy.provider === "gcs")?.errorCode === failureCode, "ACCEPT_BACKUP_STABLE_DIAGNOSTIC_LOST");
  const oldPrefix = `cyweb/${oldId}/`, manifest = await service.readManifest(await service.getSet(oldId), "r2");
  const names = [...manifest.parts.map(part => part.name), "manifest.json"], original = await r2.getObject(oldPrefix + names[0]);
  assert(original && (await r2.listObjects(oldPrefix)).length === names.length, "ACCEPT_BACKUP_R2_READBACK");
  assert(manifest.totalRecordCount > 0 && manifest.recordCounts.customers > 0 && !("backup_sets" in manifest.columns), "ACCEPT_BACKUP_EMPTY_FIXTURE");
  assert((await db.prepare("SELECT count(*) AS n FROM backup_chunks").first<{ n: number }>())?.n === 0, "ACCEPT_BACKUP_STAGING_LEFT");
  // Exercise actual R2 conditional create: the same bytes again are accepted, other bytes never.
  await r2.putObject(oldPrefix + names[0], original);
  let collision = false;
  try { await r2.putObject(oldPrefix + names[0], new Uint8Array([1])); } catch { collision = true; }
  assert(collision, "ACCEPT_BACKUP_R2_COLLISION");
  const next = { ...context, now: "2026-04-02T19:30:00.000Z", requestId: "synthetic-backup-new" };
  await create(service, "scheduled", next);
  assert(await r2.getObject(oldPrefix + names[0]), "ACCEPT_BACKUP_PENDING_REPLICA_DELETED");
  fail = false;
  // A live change after export must not appear in retried bytes.
  await service.retry(oldId, next); await finish(service, oldId, next);
  for (const name of names) assert(same(objects.get(oldPrefix + name), await r2.getObject(oldPrefix + name)), "ACCEPT_BACKUP_RETRY_REEXPORTED");
  await create(service, "manual", { ...next, requestId: "synthetic-backup-retention" });
  assert((await r2.listObjects(oldPrefix)).length === 0, "ACCEPT_BACKUP_R2_30_DAY_RETENTION");
  assert(objects.has(oldPrefix + names[0]), "ACCEPT_BACKUP_GCS_RETAIN_TOO_SHORT");
  const later = { ...next, now: "2026-10-03T19:30:00.000Z", requestId: "synthetic-backup-gcs-retention" };
  await create(service, "manual", later);
  assert(![...objects.keys()].some(key => key.startsWith(oldPrefix)), "ACCEPT_BACKUP_GCS_182_DAY_RETENTION");
  const first = await create(service, "scheduled", later), duplicate = await service.create("scheduled", { ...later, requestId: "synthetic-repeat-cron" });
  assert(first === duplicate && (await service.list()).sets.filter(row => row.backupId === first).length === 1, "ACCEPT_BACKUP_DUPLICATE_CRON");
  const other = new BackupService(db, "other-workspace", "0.7.2", { r2, gcs });
  assert((await other.list()).sets.length === 0, "ACCEPT_BACKUP_CROSS_SCOPE_LIST");
  let rejected = false; try { await other.retry(first, later); } catch { rejected = true; }
  assert(rejected, "ACCEPT_BACKUP_CROSS_SCOPE_RETRY");

  // A Cloudflare storage outage must not suppress the cross-cloud copy.
  let down = true;
  const flaky: BackupStorageProvider = {
    async putObject(key, bytes) { if (down) throw new Error("Synthetic R2 outage"); await r2.putObject(key, bytes); },
    getObject: key => r2.getObject(key), listObjects: prefix => r2.listObjects(prefix),
    deleteObject: (key, token) => r2.deleteObject(key, token),
  };
  const isolated = new BackupService(db, scope, "0.7.2", { r2: flaky, gcs });
  const gcsOnly = await create(isolated, "manual", { ...context, now: "2026-10-05T04:00:00.000Z", requestId: "synthetic-r2-outage" });
  const survived = await entry(gcsOnly);
  assert(survived?.status === "verified" && survived.copies.some(copy => copy.provider === "r2" && copy.status === "failed")
    && survived.copies.some(copy => copy.provider === "gcs" && copy.status === "verified"), "ACCEPT_BACKUP_R2_OUTAGE_BLOCKED_GCS");
  fail = true;
  const failed = await entry(await create(isolated, "manual", { ...context, now: "2026-10-12T04:00:00.000Z", requestId: "synthetic-both-outage" }));
  assert(failed?.status === "failed" && failed.copies.every(copy => copy.status === "failed"), "ACCEPT_BACKUP_BOTH_FAILURES_MASKED");

  // The first night run fails outright; the next makes one fresh attempt; later runs that night do nothing more.
  const day = (time: string) => ({ ...context, now: "2026-10-12T" + time + ":00.000Z", requestId: "synthetic-nightly-" + time });
  const keys = async () => (await db.prepare("SELECT trigger_key,status_code FROM backup_sets WHERE workspace_scope=? AND trigger_key LIKE 'daily:2026-10-13%' ORDER BY trigger_key").bind(scope).all<{ trigger_key: string; status_code: string }>()).results;
  await isolated.scheduled(day("19:30"));
  assert(JSON.stringify((await keys()).map(k => k.status_code)) === '["failed"]', "ACCEPT_BACKUP_NIGHTLY_FIRST_FAILURE");
  down = false; fail = false;
  await isolated.scheduled(day("19:45"));
  const after = await keys();
  assert(after.length === 2 && after[1].trigger_key === "daily:2026-10-13:retry" && after[1].status_code === "verified", "ACCEPT_BACKUP_NIGHTLY_RETRY");
  for (const time of ["19:50", "19:55"]) await isolated.scheduled(day(time));
  assert((await keys()).length === 2, "ACCEPT_BACKUP_NIGHTLY_RETRY_ONCE");
}
