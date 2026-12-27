/**
 * For feature tests: one call to back up a database and one to restore it, over the real steps
 * (snapshot.ts stages the rows, restore.ts loads, inserts and compares them). The bundle has the older
 * one-file shape so a test can look at a table's rows, or edit them to act as an older backup.
 */
import { assertEmptyTarget, applyChunks, clearChunks, finishLoading, loadLegacy, reconcileChunks } from "../../worker/backup/restore";
import { readStagedPart, stageSnapshot } from "../../worker/backup/snapshot";
import { encoder, sha256, upgradedLegacyData, type Data, type Manifest, type PortableBackup, type Scope } from "../../worker/backup/portable-backup";

export * from "../../worker/backup/portable-backup";
export * from "../../worker/backup/snapshot";
export * from "../../worker/backup/restore";

export async function exportPortableBackup(db: D1Database, scope: Scope, event?: { backupId: string; createdAtUtc: string }): Promise<PortableBackup & { manifest: Manifest }> {
  const at = event ?? { backupId: crypto.randomUUID(), createdAtUtc: new Date().toISOString() };
  const staged = await stageSnapshot(db, scope, at);
  const data: Data = { tables: Object.fromEntries(Object.entries(staged.columns).map(([table, columns]) => [table, { columns, rows: [] }])) };
  for (const part of staged.parts)
    for (const entry of JSON.parse(new TextDecoder().decode(await readStagedPart(db, at.backupId, part)))) data.tables[entry.table].rows.push(...entry.rows);
  await clearChunks(db);
  const dataBytes = encoder.encode(JSON.stringify(data));
  const { schemaVersion, schemaSha256, schemaMigration, recordCounts, totalRecordCount } = staged;
  const manifest: Manifest = { format: "CYBackupSet", formatVersion: 2, backupId: at.backupId, appId: "cyweb", appVersion: scope.appVersion,
    schemaVersion, schemaSha256, schemaMigration, createdAtUtc: at.createdAtUtc, sourceDatabaseEngine: "d1", workspaceScope: scope.workspaceScope,
    recordCounts, totalRecordCount, dataObjectName: "data.json", dataSha256: await sha256(dataBytes), dataByteLength: dataBytes.byteLength };
  return { manifest, manifestBytes: encoder.encode(JSON.stringify(manifest)), dataBytes };
}
export async function restoreIntoEmptyDatabase(db: D1Database, bundle: PortableBackup, workspaceScope: string): Promise<void> {
  const data = await upgradedLegacyData(bundle, workspaceScope);
  const { backupId } = JSON.parse(new TextDecoder().decode(bundle.manifestBytes)) as Manifest;
  await assertEmptyTarget(db);
  try {
    await loadLegacy(db, backupId, data);
    await finishLoading(db, null, backupId);
    while (!await applyChunks(db, backupId, 12_000));
    while (!await reconcileChunks(db, backupId));
  } finally { await clearChunks(db); }
}
