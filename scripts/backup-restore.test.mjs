import test from "node:test";
import assert from "node:assert/strict";
import { backupFixture, engine } from "./test-support/backup-fixture.mjs";

const { BackupRehearsals, BACKUP_TABLES, UPGRADES, exportPortableBackup, stageSnapshot, readStagedPart, loadPart, finishLoading, applyChunks,
  reconcileChunks, clearChunks, sha256, manifestBytes, parsePartsManifest, isRecoveryGenerationConsumed, loadBackupRehearsals } = engine;
const NOW = "2026-12-15T03:00:00.000Z", T = "2026-10-01T00:00:00Z";
function fixture(t, dailyWrites) {
  const f = backupFixture(t), rehearsals = new BackupRehearsals(f.db, "test", f.service, dailyWrites);
  let at = Date.parse(NOW);
  const now = () => new Date(at += 1000).toISOString();
  const finish = async id => { for (let i = 0; i < 100; i++) if (await f.service.advance(id, f.ctx(now()))) return; assert.fail("backup never settled"); };
  const backup = async () => { const id = await f.service.create("manual", f.ctx(now())); await finish(id); return id; };
  const input = (backupId, provider = "r2", more = {}) => ({ backupId, selectionConfirmation: backupId, targetConfirmation: "isolated_empty_database",
    role: "SUPER_ADMIN", isActive: true, provider, targetGeneration: "20261215a", ...more });
  const start = (id, provider, more) => rehearsals.start(f.target, input(id, provider, more), f.ctx(now()));
  const step = id => rehearsals.advance(f.target, id, "20261215a", now());
  /** Steps until done, sleeping through any pause. */
  const run = async id => { const seen = []; for (let i = 0; i < 400; i++) { const p = await step(id); seen.push(p);
    if (p.phase === "completed") return seen; if (p.resumeAfter) at = Date.parse(p.resumeAfter); } assert.fail("rehearsal never completed"); };
  return { ...f, rehearsals, backup, start, step, run, now, input, actions: () => f.live.prepare("SELECT action FROM audit_events WHERE action LIKE 'backup.rehearsal.%' ORDER BY id").all().map(row => row.action) };
}
/** Values that are easy to lose on the way: numbers, types, quotes, emoji, control characters, self references, a row larger than a chunk. */
function awkward(sql) {
  const audit = sql.prepare("INSERT INTO audit_events(entity_type,entity_key,action,occurred_at,request_id,metadata_json) VALUES(?,?,'synthetic.test',?,?,?)");
  for (const value of ["", " ", "1.0", "007", "null", "'\"\\/\b\f\n\r\t", "中文🙂\u2028", "\u0001", "[1,2]", '{"a":[1.50]}']) audit.run("synthetic", "x" + value, T, value, JSON.stringify(value));
  audit.run("large", "large", T, null, JSON.stringify("大".repeat(400_000)));
  const category = sql.prepare("INSERT INTO item_categories(id,parent_id,code,name,updated_at) VALUES(?,?,?,?,?)");
  // A child inserted before its parent.
  sql.exec("BEGIN; PRAGMA defer_foreign_keys=ON");
  category.run(901, 902, "901", "子", T); category.run(902, null, "902", "父", T);
  sql.exec("COMMIT");
}

test("more data than the old limits (24 MB, 100,000 rows) is backed up and restored whole, over several days of writes", async t => {
  const f = fixture(t);
  awkward(f.live);
  f.live.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<110000)
    INSERT INTO audit_events(entity_type,entity_key,action,occurred_at,metadata_json)
    SELECT 'synthetic',i,'synthetic.test','${T}',json_object('n',i,'text',printf('%.*c',180,'x')) FROM n`);
  const before = f.contents(f.live), id = await f.backup(), set = (await f.service.list()).sets[0];
  assert.ok(set.byteLength > 24 * 1024 * 1024, `${set.byteLength} bytes`); assert.ok(set.recordCount > 110_000);
  const { rehearsalId } = await f.start(id, "gcs"), steps = await f.run(rehearsalId);
  assert.ok(steps.some(step => step.resumeAfter?.endsWith("T00:00:00.000Z")), "pauses when the day's share of writes is used");
  assert.deepEqual([...new Set(steps.map(step => step.phase))], ["load", "safety_backup", "apply", "reconcile", "completed"]);
  const after = f.contents(f.spare);
  for (const table of BACKUP_TABLES) {
    // The live database went on recording its own backup afterwards.
    const kept = table === "audit_events" ? before[table].filter(row => !row.includes('"backup.')) : before[table];
    const got = table === "audit_events" ? after[table].filter(row => !row.includes('"backup.')) : after[table];
    assert.equal(got.length, kept.length, table); assert.ok(got.every((row, i) => row === kept[i]), table);
  }
  assert.deepEqual(f.spare.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(f.spare.prepare("SELECT count(*) n FROM backup_chunks").get().n, 0);
  assert.deepEqual(f.actions(), ["backup.rehearsal.started", "backup.rehearsal.verified"]);
  assert.equal(await isRecoveryGenerationConsumed(f.db, "test", "20261215a"), true);
  const [entry] = await loadBackupRehearsals(f.db, "test");
  assert.equal(entry.status, "verified"); assert.equal(entry.provider, "gcs");
  assert.equal(await f.rehearsals.active(f.target, "20261215a"), null);
});
test("every step can be cut off, before or after its writes, and called again", async t => {
  const f = fixture(t); awkward(f.live);
  const id = await f.backup(), { rehearsalId } = await f.start(id), { batch } = f.target;
  let calls = 0, cuts = 0, last;
  f.target.batch = async statements => {
    // Not in the last count of all tables: that is four reads in a row, which this many cuts would never let through.
    if (statements.length > 1 && last?.phase === "reconcile") return batch(statements);
    calls++;
    if (calls % 5 === 1) { cuts++; throw Error("Network connection lost."); }
    const results = await batch(statements);
    if (calls % 5 === 3) { cuts++; throw Error("Worker exceeded CPU time limit."); }
    return results;
  };
  for (let i = 0; i < 300 && last?.phase !== "completed"; i++) {
    try { last = await f.step(rehearsalId); }
    catch (error) { assert.equal(error.message, "BACKUP_REHEARSAL_STEP_INTERRUPTED"); assert.ok(await f.rehearsals.active(f.target, "20261215a")); }
  }
  assert.equal(last.phase, "completed"); assert.ok(cuts >= 4);
  assert.deepEqual(f.contents(f.spare).item_categories, f.contents(f.live).item_categories);
});
test("a step that is killed without a word is counted, and five in a row end the restore", async t => {
  const f = fixture(t), id = await f.backup(), { rehearsalId } = await f.start(id);
  const { getObject } = f.r2; let killed = 0;
  // A killed Worker never answers: the call hangs and the claim runs out.
  f.r2.getObject = () => { killed++; return new Promise(() => {}); };
  for (let i = 0; i < 5; i++) {
    void f.step(rehearsalId); await new Promise(resolve => setTimeout(resolve, 20));
    const waiting = killed; await f.step(rehearsalId); assert.equal(killed, waiting, "a live claim is left alone");
    f.live.exec("UPDATE backup_rehearsals SET lease_until='2026-12-15T00:00:00.000Z'");
  }
  f.r2.getObject = getObject;
  await assert.rejects(f.step(rehearsalId), { message: "BACKUP_RECOVERY_UNAVAILABLE" });
  assert.equal(killed, 5);
  await f.run((await f.start(id)).rehearsalId);
});
test("a damaged file or manifest stops before anything is inserted, and the target can still be used", async t => {
  const f = fixture(t), id = await f.backup(), key = `cyweb/${id}/data-0001.json`, good = f.r2.objects.get(key).slice();
  f.r2.objects.get(key)[good.length >> 1] ^= 1;
  const { rehearsalId } = await f.start(id);
  await assert.rejects(f.step(rehearsalId), { message: "BACKUP_RECOVERY_UNAVAILABLE" });
  assert.equal(await isRecoveryGenerationConsumed(f.db, "test", "20261215a"), false);
  await assert.rejects(f.step(rehearsalId), { message: "BACKUP_ISOLATED_RECOVERY_FAILED" });
  const manifest = f.r2.objects.get(`cyweb/${id}/manifest.json`); manifest[manifest.length >> 1] ^= 1;
  await assert.rejects(f.start(id));
  manifest[manifest.length >> 1] ^= 1; f.r2.objects.set(key, good);
  await f.run((await f.start(id)).rehearsalId);
});
test("a restored row that differs is found, and the target is locked for good", async t => {
  const f = fixture(t); awkward(f.live);
  const id = await f.backup(), { rehearsalId } = await f.start(id);
  while ((await f.step(rehearsalId)).phase !== "reconcile");
  f.spare.exec("UPDATE item_categories SET name='字' WHERE id=901");
  await assert.rejects(f.step(rehearsalId), { message: "BACKUP_ISOLATED_RECOVERY_FAILED" });
  assert.deepEqual(f.actions(), ["backup.rehearsal.started", "backup.rehearsal.failed"]);
  await assert.rejects(f.start(id), { message: "BACKUP_TARGET_ALREADY_REHEARSED" });
  await assert.rejects(f.start(id, "r2", { targetGeneration: "20261216b" }), { message: "BACKUP_TARGET_NOT_EMPTY" });
});
test("an extra row in a restored table is found too", async t => {
  const f = fixture(t), id = await f.backup(), { rehearsalId } = await f.start(id);
  while ((await f.step(rehearsalId)).phase !== "reconcile");
  f.spare.exec(`INSERT INTO item_categories(code,name,updated_at) VALUES('extra','多','${T}')`);
  await assert.rejects(f.step(rehearsalId), { message: "BACKUP_ISOLATED_RECOVERY_FAILED" });
});
test("a row pointing to nothing is refused by the target, never restored quietly", async t => {
  const f = fixture(t);
  f.live.exec(`PRAGMA foreign_keys=OFF; INSERT INTO item_categories(id,parent_id,code,name,updated_at) VALUES(901,999999,'901','孤','${T}'); PRAGMA foreign_keys=ON`);
  const { rehearsalId } = await f.start(await f.backup());
  await assert.rejects(f.run(rehearsalId), { message: "BACKUP_ISOLATED_RECOVERY_FAILED" });
  assert.equal(f.spare.prepare("SELECT count(*) AS n FROM item_categories WHERE id=901").get().n, 0);
});
test("start refuses the wrong person, confirmation, target and an unfinished restore", async t => {
  const f = fixture(t), id = await f.backup();
  await assert.rejects(f.start(id, "r2", { role: "ADMIN" })); await assert.rejects(f.start(id, "r2", { isActive: false }));
  await assert.rejects(f.start(id, "r2", { selectionConfirmation: "x" })); await assert.rejects(f.start(id, "s3"));
  await assert.rejects(f.rehearsals.start(f.db, f.input(id), f.ctx(NOW)), { message: "BACKUP_RECOVERY_TARGET_NOT_ISOLATED" });
  await assert.rejects(f.start(crypto.randomUUID()));
  const first = await f.start(id), second = await f.start(id); // nothing inserted yet: the newer one takes over
  await assert.rejects(f.step(first.rehearsalId));
  while ((await f.step(second.rehearsalId)).phase !== "apply");
  await f.step(second.rehearsalId);
  await assert.rejects(f.start(id), { message: "BACKUP_REHEARSAL_IN_PROGRESS" });
  await f.run(second.rehearsalId);
  assert.equal(f.live.prepare("SELECT count(*) n FROM backup_sets WHERE trigger_kind='pre_restore'").get().n, 1);
});
test("nothing is restored unless the live database's own safety backup reached both clouds", async t => {
  const f = fixture(t), id = await f.backup();
  f.gcs.putObject = async () => { throw Error("BACKUP_GCS_UPLOAD_FAILED"); };
  const { rehearsalId } = await f.start(id);
  await assert.rejects(async () => { for (;;) await f.step(rehearsalId); }, { message: "BACKUP_NO_VERIFIED_COPY_AVAILABLE" });
  assert.equal(await isRecoveryGenerationConsumed(f.db, "test", "20261215a"), false);
  assert.equal(f.spare.prepare("SELECT count(*) n FROM app_members").get().n, 0);
});
test("a one-file backup from the older version still restores", async t => {
  const f = fixture(t); awkward(f.live);
  const id = crypto.randomUUID(), before = f.contents(f.live);
  const bundle = await exportPortableBackup(f.db, { workspaceScope: "test", appVersion: "0.34.31" }, { backupId: id, createdAtUtc: NOW });
  await f.r2.putObject(`cyweb/${id}/data.json`, bundle.dataBytes); await f.r2.putObject(`cyweb/${id}/manifest.json`, bundle.manifestBytes);
  f.live.prepare(`INSERT INTO backup_sets(backup_id,created_at,schema_version,data_sha256,data_byte_length,total_record_count,status_code,workspace_scope,app_version,trigger_kind,trigger_key)
    VALUES(?,?,'0007_retired_entity_ids',?,?,?,'verified','test','0.34.31','scheduled','daily:2026-12-15')`)
    .run(id, NOW, bundle.manifest.dataSha256, bundle.manifest.dataByteLength, bundle.manifest.totalRecordCount);
  f.live.prepare("INSERT INTO backup_copies(backup_id,provider_code,status_code,object_prefix,updated_at) VALUES(?,'r2','verified',?,?)").run(id, `cyweb/${id}/`, NOW);
  await f.run((await f.start(id)).rehearsalId);
  assert.deepEqual(f.contents(f.spare), before);
});
test("a split backup from an earlier schema goes through the upgrade steps for the tables they name", async t => {
  const f = fixture(t); awkward(f.live);
  const manifest = await stageSnapshot(f.db, { workspaceScope: "test", appVersion: "0.34.32" }, { backupId: crypto.randomUUID(), createdAtUtc: NOW });
  const files = [];
  for (const part of manifest.parts) { const bytes = await readStagedPart(f.db, manifest.backupId, part); files.push(bytes); part.byteLength = bytes.length; part.sha256 = await sha256(bytes); }
  // As if it came from the migration before this one, without a later table and column.
  manifest.schemaMigration = "0118_supplier_erp_sync";
  const older = parsePartsManifest(manifestBytes(manifest), "test");
  for (const [index, bytes] of files.entries()) await loadPart(f.target, older, index, bytes);
  const apply = data => { const table = data.tables.item_categories, name = table.columns.indexOf("name"); for (const row of table.rows) row[name] += "類"; };
  await assert.rejects(finishLoading(f.target, older, older.backupId, [{ migration: "0119_x", apply }]), { message: "BACKUP_UPGRADE_TABLES_REQUIRED" });
  await finishLoading(f.target, older, older.backupId, [{ migration: "0119_x", tables: ["item_categories"], apply }, { migration: "0117_y", apply: () => assert.fail() }]);
  while (!await applyChunks(f.target, older.backupId, 12_000));
  while (!await reconcileChunks(f.target, older.backupId));
  await clearChunks(f.target);
  assert.deepEqual(f.spare.prepare("SELECT name FROM item_categories ORDER BY id").all().map(row => row.name).slice(-2), ["子類", "父類"]);
});
test("upgrade steps from now on name their tables, and every table can be ordered and compared", async t => {
  const f = fixture(t);
  for (const step of UPGRADES) if (step.migration > "0119_backup_parts") assert.ok(step.tables?.length, step.migration + " must list the tables it changes");
  const edges = f.live.prepare(`SELECT DISTINCT sm.name child, fk."table" parent FROM sqlite_master sm JOIN pragma_foreign_key_list(sm.name) fk WHERE sm.type='table'`).all()
    .filter(edge => BACKUP_TABLES.includes(edge.child) && edge.child !== edge.parent);
  let left = [...BACKUP_TABLES]; const done = new Set();
  while (left.length) {
    const ready = left.filter(table => edges.every(edge => edge.child !== table || done.has(edge.parent)));
    assert.ok(ready.length, "tables refer to each other in a circle, or to a table outside the backup: " + left);
    ready.forEach(table => done.add(table)); left = left.filter(table => !done.has(table));
  }
  for (const table of BACKUP_TABLES) {
    const key = f.live.prepare(`SELECT count(*) n FROM pragma_table_info('${table}') WHERE pk>0`).get().n;
    assert.ok(key || table === "work_log_entry_platforms", table + " needs a primary key (or an entry in NATURAL_KEYS) so a restore can be compared");
  }
});
