import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";
const built = await build({ entryPoints:["worker/backup/backup-service.ts"], bundle:true, write:false, platform:"node", format:"esm" });
const { BackupService, loadQuarterlyRehearsalReminder } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));

function fixture(t) {
  const { db, sql } = botCenterFixture();
  t.after(() => sql.close());
  function provider() {
    const objects = new Map();
    return { objects,
      async putObject(key, bytes) { assert.ok(!objects.has(key)); objects.set(key, bytes.slice()); },
      async getObject(key) { return objects.get(key)?.slice() ?? null; },
      async listObjects() { return []; }, async deleteObject() { assert.fail(); }
    };
  }
  const r2 = provider(), gcs = provider();
  const service = new BackupService(db,"test","0.33.56",{ r2,gcs });
  const at = time => "2026-12-15T" + time + ":00.000Z"; // Wednesday in Taiwan
  const tick = time => service.scheduled({ now:at(time),actorMemberId:null,requestId:crypto.randomUUID() });
  const states = () => sql.prepare("SELECT status_code FROM backup_copies ORDER BY id").all().map(x=>x.status_code);
  const notice = time => loadQuarterlyRehearsalReminder(db,"test",at(time));
  return { r2,gcs,service,tick,states,sql,notice };
}

test("staged Wednesday export, verification and replication use one immutable snapshot",async t=>{
  const {r2,gcs,tick,states,sql,notice}=fixture(t);
  await tick("19:30");
  assert.deepEqual(states(),["pending","pending"]);
  assert.equal(r2.objects.size,2);
  const bytes = [...r2.objects.values()][0];
  const data = JSON.parse(new TextDecoder().decode(bytes));
  for (const table of Object.values(data.tables)) {
    const keys = table.rows.map(r=>JSON.stringify(r));
    assert.deepEqual(keys,keys.slice().sort());
  }
  sql.exec("UPDATE app_members SET display_name='changed'");
  await tick("19:35");
  assert.deepEqual(states(),["verified","pending"]);
  assert.equal(gcs.objects.size,0);
  await tick("19:40");
  assert.deepEqual(states(),["verified","pending"]);
  assert.deepEqual([...gcs.objects.values()],[...r2.objects.values()]);
  await tick("19:45");
  await tick("19:50");
  assert.deepEqual(states(),["verified","verified"]);
  assert.equal((await notice("20:30")).incompleteCopies,undefined);
});
test("interrupted R2 with live lease waits, then verifies original without re-export",async t=>{
  const {tick,states,sql}=fixture(t);
  await tick("19:30");
  sql.exec("UPDATE backup_copies SET lease_until='2026-12-15T19:40:00.000Z' WHERE provider_code='r2'");
  await tick("19:35");
  assert.deepEqual(states(),["pending","pending"]);
  await tick("19:40");
  assert.deepEqual(states(),["verified","pending"]);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM backup_sets").get().n,1);
});
test("mismatched manifest, corrupt bytes and exhausted retries cannot yield a verified copy",async t=>{
  const {tick,states,sql,r2,notice}=fixture(t);
  await tick("19:30");
  const k=[...r2.objects.keys()][1];
  const m=JSON.parse(new TextDecoder().decode(r2.objects.get(k)));
  m.schemaSha256="f".repeat(64);
  r2.objects.set(k,new TextEncoder().encode(JSON.stringify(m)));
  await tick("19:35");
  assert.equal(states()[0],"failed");
  await tick("19:40");
  await tick("19:45");
  assert.equal(r2.objects.size,4);
  [...r2.objects.values()][2][0]^=1;
  await tick("19:50");
  await tick("19:55");
  await tick("20:05");
  assert.deepEqual(states(),["failed","failed","failed","failed"]);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM backup_sets").get().n,2);
  assert.equal((await notice("20:25")).incompleteCopies,undefined);
  assert.deepEqual((await notice("20:30")).incompleteCopies,["2026-12-16 R2","2026-12-16 GCS"]);
});
test("crash before copy creation releases the daily retry, and R2 outage still allows GCS",async t=>{
  const {tick,sql,r2,states}=fixture(t);
  await tick("19:30");
  sql.exec("DELETE FROM backup_copies");
  await tick("19:40");
  r2.putObject=async()=>{throw Error("outage")};
  await tick("19:45");
  await tick("19:50");
  assert.deepEqual(states(),["failed","verified"]);
});
test("damaged GCS data never invalidates verified R2 or gets silently overwritten",async t=>{
  const {tick,gcs,states,notice}=fixture(t);
  for(const time of ["19:30","19:35","19:40"])await tick(time);
  [...gcs.objects.values()][0][0]^=1;
  await tick("19:45");
  assert.deepEqual(states(),["verified","failed"]);
  assert.deepEqual((await notice("20:30")).incompleteCopies,["2026-12-16 GCS"]);
});

test("large backups resume at a content-bound row boundary for each provider",async t=>{
  const {tick,states,sql}=fixture(t);
  sql.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<50001)
    INSERT INTO audit_events(entity_type,entity_key,action,occurred_at)
    SELECT 'synthetic',i,'synthetic.test','2026-10-01T00:00:00Z' FROM n`);
  await tick("19:30");
  await tick("19:35");
  assert.deepEqual(states(),["pending","pending"]);
  await tick("19:40");
  assert.deepEqual(states(),["verified","pending"]);
  await tick("19:45");
  await tick("19:50");
  assert.deepEqual(states(),["verified","pending"]);
  await tick("19:55");
  assert.deepEqual(states(),["verified","verified"]);
  assert.equal(sql.prepare("SELECT count(*) n FROM audit_events WHERE action='backup.copy.progress'").get().n,2);
});
test("two interrupted reads release the next attempt and never mark partial data verified",async t=>{
  const {tick,states,sql}=fixture(t);
  await tick("19:30");
  sql.exec("UPDATE backup_copies SET lease_until='2026-12-15T19:40:00.000Z',last_error_code='BACKUP_RETRY_INTERRUPTED' WHERE provider_code='r2'");
  await tick("19:40");
  assert.equal(states()[0],"failed");
  await tick("19:45");
  await tick("19:50");
  await tick("19:55");
  assert.deepEqual(states(),["failed","failed","verified","pending"]);
});
test("two prior cross-cloud jobs catch up from original R2 objects on an R2-only night",async t=>{
  const {service,states,gcs,r2}=fixture(t);
  const run = iso => service.scheduled({now:iso+".000Z",actorMemberId:null,requestId:crypto.randomUUID()});
  for(const date of ["2026-12-12","2026-12-15"]){
    await run(date+"T19:30:00");
    await run(date+"T19:35:00");
  }
  for(const minute of [30,35,40,45,50,55]) await run("2026-12-16T19:"+minute+":00");
  assert.deepEqual(states(),["verified","verified","verified","verified","verified","absent"]);
  assert.equal(gcs.objects.size,4);
  for(const [key,bytes] of gcs.objects)assert.deepEqual(bytes,r2.objects.get(key));
});
