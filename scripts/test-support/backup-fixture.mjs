import assert from "node:assert/strict";
import { build } from "esbuild";
import { botCenterFixture } from "./bot-center-fixture.mjs";

const load = async entry => {
  const built = await build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "esm" });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
};
export const engine = await load("scripts/test-support/backup-engine.ts");

/** The D1 limits a local SQLite does not have: 2,000,000 bytes per value, 100,000 bytes per statement, 100 parameters. */
function limited(db) {
  const value = v => { if (typeof v === "string") assert.ok(Buffer.byteLength(v) <= 2_000_000, "D1 value too large"); return v; };
  const rows = result => { for (const row of result?.results ?? []) Object.values(row).forEach(value); return result; };
  const wrap = statement => ({ inner: statement,
    bind(...params) { assert.ok(params.length <= 100); params.forEach(value); return wrap(statement.bind(...params)); },
    async first(column) { return statement.first(column); }, async all() { return rows(await statement.all()); }, async run() { return statement.run(); } });
  return { prepare(sql) { assert.ok(Buffer.byteLength(sql) <= 100_000, "D1 statement too long"); return wrap(db.prepare(sql)); },
    async batch(statements) { const results = await db.batch(statements.map(s => s.inner)); results.forEach(rows); return results; } };
}
export function memoryProvider() {
  const objects = new Map();
  return { objects,
    async putObject(key, bytes) {
      const old = objects.get(key);
      if (old) { if (Buffer.compare(old, bytes)) throw Error("BACKUP_STORAGE_COLLISION"); return; }
      objects.set(key, bytes.slice());
    },
    async getObject(key) { return objects.get(key)?.slice() ?? null; },
    async listObjects(prefix) { return [...objects].filter(([key]) => key.startsWith(prefix)).map(([key, bytes]) => ({ key, byteSize: bytes.length, versionToken: key })); },
    async deleteObject(key) { objects.delete(key); } };
}
export function backupFixture(t) {
  const live = botCenterFixture(), spare = botCenterFixture("SUPER_ADMIN", false, { seedMember: false });
  t.after(() => { live.sql.close(); spare.sql.close(); });
  const db = limited(live.db), target = limited(spare.db), r2 = memoryProvider(), gcs = memoryProvider();
  const service = new engine.BackupService(db, "test", "0.34.32", { r2, gcs });
  const ctx = (now, requestId = crypto.randomUUID()) => ({ now, actorMemberId: 1, requestId });
  const tick = now => service.scheduled({ ...ctx(now), actorMemberId: null });
  const copies = () => live.sql.prepare("SELECT status_code FROM backup_copies ORDER BY id").all().map(row => row.status_code);
  /** Every table of a database as it stands, without the backup machinery's own tables. */
  const contents = sql => Object.fromEntries(engine.BACKUP_TABLES.map(table => [table,
    sql.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all().map(row => JSON.stringify(row)).sort()]));
  return { live: live.sql, spare: spare.sql, db, target, r2, gcs, service, ctx, tick, copies, contents };
}
/** Five minutes later, as often as needed. */
export function* clock(start) { for (let at = Date.parse(start); ; at += 300000) yield new Date(at).toISOString(); }
