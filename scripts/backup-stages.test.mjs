import test from "node:test";
import assert from "node:assert/strict";
import { backupFixture, engine } from "./test-support/backup-fixture.mjs";

const { loadQuarterlyRehearsalReminder, loadBackupHistory, exportPortableBackup } = engine;
const text = bytes => new TextDecoder().decode(bytes);
function fixture(t) {
  const f = backupFixture(t);
  const at = time => "2026-12-15T" + time + ":00.000Z"; // Wednesday in Taiwan
  return { ...f, at, night: time => f.tick(at(time)), notice: time => loadQuarterlyRehearsalReminder(f.db, "test", at(time)),
    staged: () => f.live.prepare("SELECT count(*) n FROM backup_chunks").get().n,
    // More data than one step moves (8 MB of work), so a night needs several ticks.
    grow(megabytes) {
      const insert = f.live.prepare("INSERT INTO audit_events(entity_type,entity_key,action,occurred_at,metadata_json) VALUES('synthetic',?,'synthetic.test','2026-10-01T00:00:00Z',?)");
      f.live.exec("BEGIN");
      for (let i = 0; i < megabytes * 50; i++) insert.run(String(i), JSON.stringify({ text: "測".repeat(6800) }));
      f.live.exec("COMMIT");
    } };
}
// Every slot of one night: 03:30-05:55 in Taiwan without 04:00.
const SLOTS = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 15, 19, 30 + i * 5)).toISOString().slice(11, 16)).filter(time => time !== "20:00");
const after = time => SLOTS.filter(slot => slot > time);
const audits = (f, action) => f.live.prepare("SELECT count(*) n FROM audit_events WHERE action=?").get(action).n;

test("a small Wednesday night finishes one cloud per tick from one immutable snapshot", async t => {
  const f = fixture(t);
  await f.night("19:30");
  assert.deepEqual(f.copies(), ["verified", "pending"]);
  assert.ok(f.staged() > 0);
  f.live.exec("UPDATE app_members SET display_name='changed'");
  await f.night("19:35");
  assert.deepEqual(f.copies(), ["verified", "verified"]);
  assert.deepEqual([...f.gcs.objects], [...f.r2.objects]);
  assert.ok([...f.r2.objects.keys()].every(key => /\/(data-\d{4}|manifest)\.json$/.test(key)));
  const names = [...f.r2.objects].filter(([key]) => key.includes("data-")).flatMap(([, bytes]) => JSON.parse(text(bytes)))
    .find(entry => entry.table === "app_members");
  assert.ok(JSON.stringify(names).includes("合成同事"));
  assert.equal(f.staged(), 0, "the staging copy is removed once both clouds hold the backup");
  const set = f.live.prepare("SELECT * FROM backup_sets").get();
  assert.equal(set.status_code, "verified"); assert.equal(set.manifest_json, null); assert.equal(set.format_version, 3);
  assert.match(set.data_sha256, /^[0-9a-f]{64}$/); assert.ok(set.data_byte_length > 0 && set.total_record_count > 0);
  await f.night("19:40");
  assert.equal(f.live.prepare("SELECT count(*) n FROM backup_sets").get().n, 1);
  assert.equal((await f.notice("22:00")).incompleteCopies, undefined);
});
test("a large night moves a bounded amount per tick and shows progress", async t => {
  const f = fixture(t); f.grow(20);
  let used = 0, before = 0, put = 0, got = 0, progress = -1;
  for (const provider of [f.r2, f.gcs]) {
    const { putObject, getObject } = provider;
    provider.putObject = async (key, bytes) => { put += bytes.length; return putObject(key, bytes); };
    provider.getObject = async key => { const bytes = await getObject(key); got += bytes?.length ?? 0; return bytes; };
  }
  for (const time of SLOTS) {
    put = got = 0; await f.night(time); used++;
    assert.ok(2 * put + got <= 10.5 * 1024 * 1024, `one tick moved ${put} up and ${got} back`);
    const [set] = (await loadBackupHistory(f.db, "test", true)).sets;
    before = set.copies.reduce((sum, copy) => sum + (copy.status === "verified" ? 100 : copy.progress), 0);
    assert.ok(before > progress); progress = before;
    if (!set.inProgress) break;
  }
  assert.deepEqual(f.copies(), ["verified", "verified"]);
  assert.ok(used >= 12 && used <= 16, `${used} of ${SLOTS.length} ticks`);
});
test("a live claim waits; an expired one continues where the files stopped, without a new export", async t => {
  const f = fixture(t); f.grow(12);
  await f.night("19:30");
  const uploaded = f.live.prepare("SELECT uploaded_parts n FROM backup_copies WHERE provider_code='r2'").get().n;
  assert.ok(uploaded > 0);
  f.live.exec("UPDATE backup_copies SET lease_until='2026-12-15T19:40:00.000Z' WHERE provider_code='r2'");
  await f.night("19:35");
  assert.equal(f.live.prepare("SELECT uploaded_parts n FROM backup_copies WHERE provider_code='r2'").get().n, uploaded);
  await f.night("19:40"); // after an interruption: a single file
  assert.equal(f.live.prepare("SELECT uploaded_parts n FROM backup_copies WHERE provider_code='r2'").get().n, uploaded + 1);
  for (const time of after("19:40")) await f.night(time);
  assert.equal(f.copies()[0], "verified");
  assert.equal(f.live.prepare("SELECT count(*) n FROM backup_sets").get().n, 1);
});
test("two interruptions in a row release the night: the other cloud is still made, partial data is never verified", async t => {
  const f = fixture(t); f.grow(12);
  await f.night("19:30");
  f.live.exec("UPDATE backup_copies SET lease_until='2026-12-15T19:40:00.000Z',last_error_code='BACKUP_RETRY_INTERRUPTED' WHERE provider_code='r2'");
  await f.night("19:40");
  assert.deepEqual(f.copies(), ["failed", "pending"]);
  for (const time of after("19:40")) await f.night(time);
  assert.deepEqual(f.copies(), ["failed", "verified"]);
  assert.equal(f.live.prepare("SELECT status_code s FROM backup_sets").get().s, "verified");
});
test("damaged files, a damaged manifest and exhausted retries never give a verified copy", async t => {
  const f = fixture(t);
  const spoil = (provider, name) => { const { getObject } = provider;
    provider.getObject = async key => { const bytes = await getObject(key); if (bytes && key.endsWith(name)) bytes[bytes.length >> 1] ^= 1; return bytes; }; };
  spoil(f.r2, "data-0001.json"); spoil(f.gcs, "manifest.json");
  for (const time of ["19:30", "19:35", "19:40", "19:45", "19:50"]) await f.night(time);
  assert.deepEqual(f.copies(), ["failed", "failed", "failed", "failed"]);
  assert.equal(f.live.prepare("SELECT count(*) n FROM backup_sets").get().n, 2, "one retry a night");
  assert.equal(f.staged(), 0);
  assert.equal((await f.notice("21:55")).incompleteCopies, undefined, "no notice while the night is still open");
  assert.deepEqual((await f.notice("22:00")).incompleteCopies, ["2026-12-16 R2", "2026-12-16 GCS"]);
});
test("a crash before the copies are listed releases the daily retry, and an R2 outage still allows GCS", async t => {
  const f = fixture(t); f.grow(12);
  await f.night("19:30");
  f.live.exec("DELETE FROM backup_copies");
  await f.night("19:40");
  assert.equal(f.staged(), 0);
  f.r2.putObject = async () => { throw Error("outage"); };
  for (const time of after("19:40")) await f.night(time);
  assert.deepEqual(f.copies(), ["failed", "verified"]);
});
test("a failed GCS copy is made again later from the verified R2 files, not from new data", async t => {
  const f = fixture(t), { putObject } = f.gcs;
  f.gcs.putObject = async () => { throw Error("BACKUP_GCS_REQUEST_FAILED"); };
  await f.night("19:30"); await f.night("19:35");
  assert.deepEqual(f.copies(), ["verified", "failed"]);
  assert.equal(f.staged(), 0);
  assert.deepEqual((await f.notice("22:00")).incompleteCopies, ["2026-12-16 GCS"]);
  f.gcs.putObject = putObject;
  f.live.exec("UPDATE app_members SET display_name='changed'");
  await f.night("19:40");
  assert.deepEqual(f.copies(), ["verified", "failed"], "ten minutes apart");
  await f.night("19:45");
  assert.deepEqual(f.copies(), ["verified", "verified"]);
  assert.deepEqual([...f.gcs.objects], [...f.r2.objects]);
  assert.equal(audits(f, "backup.copy.failed"), 1);
});
test("a manual backup left halfway is finished by the night, and its button only retries a failed copy", async t => {
  const f = fixture(t); f.grow(12);
  const id = await f.service.create("manual", f.ctx(f.at("03:00")));
  let set = (await f.service.list()).sets[0];
  assert.equal(set.inProgress, true); assert.equal(set.canRetry, false);
  await f.night("19:30");
  for (const time of after("19:30")) await f.night(time);
  set = (await f.service.list()).sets.find(item => item.backupId === id);
  assert.equal(set.inProgress, false);
  assert.deepEqual(set.copies.map(copy => copy.status), ["verified", "verified"]);
  assert.ok(f.copies().every(status => status === "verified"));
});
test("staging left by a stuck backup is cleared by the next one after a day", async t => {
  const f = fixture(t); f.grow(12);
  await f.night("19:30");
  await f.tick("2026-12-17T19:30:00.000Z");
  const [first] = f.live.prepare("SELECT backup_id,status_code FROM backup_sets ORDER BY created_at").all();
  assert.equal(first.status_code, "failed");
  assert.equal(f.live.prepare("SELECT count(*) n FROM backup_chunks WHERE backup_id=?").get(first.backup_id).n, 0);
});
test("retention removes every file of an expired backup and nothing else", async t => {
  const f = fixture(t); f.grow(3);
  for (const time of SLOTS) await f.night(time);
  const [old] = f.live.prepare("SELECT backup_id FROM backup_sets").all();
  assert.ok([...f.r2.objects.keys()].length > 3);
  for (const time of SLOTS) await f.tick(`2027-01-15T${time}:00.000Z`);
  assert.equal([...f.r2.objects.keys()].filter(key => key.includes(old.backup_id)).length, 0);
  assert.ok(f.r2.objects.size > 0 && f.gcs.objects.size > 3, "the 182-day GCS copy stays");
});
test("a one-file backup from the older version still gets its missing GCS copy", async t => {
  const f = fixture(t), id = crypto.randomUUID(), created = "2026-12-14T19:30:00.000Z";
  const bundle = await exportPortableBackup(f.db, { workspaceScope: "test", appVersion: "0.34.31" }, { backupId: id, createdAtUtc: created });
  await f.r2.putObject(`cyweb/${id}/data.json`, bundle.dataBytes); await f.r2.putObject(`cyweb/${id}/manifest.json`, bundle.manifestBytes);
  f.live.prepare(`INSERT INTO backup_sets(backup_id,created_at,schema_version,data_sha256,data_byte_length,total_record_count,status_code,workspace_scope,app_version,trigger_kind,trigger_key)
    VALUES(?,?,'0007_retired_entity_ids',?,?,?,'verified','test','0.34.31','scheduled','daily:2026-12-15')`)
    .run(id, created, bundle.manifest.dataSha256, bundle.manifest.dataByteLength, bundle.manifest.totalRecordCount);
  for (const [provider, status] of [["r2", "verified"], ["gcs", "failed"]])
    f.live.prepare("INSERT INTO backup_copies(backup_id,provider_code,status_code,object_prefix,updated_at) VALUES(?,?,?,?,?)").run(id, provider, status, `cyweb/${id}/`, created);
  await f.service.retry(id, f.ctx("2026-12-15T03:00:00.000Z"));
  assert.deepEqual(f.copies(), ["verified", "verified"]);
  assert.deepEqual([...f.gcs.objects], [...f.r2.objects]);
});
