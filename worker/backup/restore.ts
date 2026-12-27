import { BACKUP_TABLES, CURRENT_MIGRATION, UPGRADES, balancedAnd, check, decoder, emptyTargetGuard, encoder, identifier, layout, same,
  type BackupUpgrade, type Cell, type Data } from "./portable-backup";
import { CHUNK_BYTES, type PartsManifest } from "./snapshot";

/**
 * Restore into an empty, isolated database, in steps that each fit one Worker invocation:
 * load the files into the target's own backup_chunks, insert the chunks table by table, then compare every row.
 * The rows never pass through the Worker again after loading; D1 inserts and compares them from backup_chunks.
 * Chunks record how far they got (state 0 loaded, 1 inserted, 2 compared), so a step that was cut off is simply repeated.
 * The caller owns authorization, target isolation and confirmation.
 */
const MAX_BIND_BYTES = 1_000_000;
/** Seeded by the migrations and always replaced by the backup's rows. */
const REPLACED_SEEDS = ["hr_leave_types", "hr_shift_types", "hr_job_titles", "hr_stores", "regions", "customer_statuses"];
/** Later seeds (0061 platforms, 0101 name tags, 0108 pending law, 0120 item category groups): kept when the backup is older than the table. */
const OPTIONAL_SEEDS = ["item_web_platforms", "item_name_tags", "hr_legal_schedules", "item_category_groups"];
/** No primary key; this pair is unique. */
const NATURAL_KEYS: Record<string, string[]> = { work_log_entry_platforms: ["work_log_entry_id", "work_log_platform_id"] };

/** Told the D1 row writes of each finished transaction. */
type Progress = (written: number) => Promise<void>;
interface Chunk { seq: number; table_name: string; row_count: number; bytes: number; columns_json: string }
const written = (results: D1Result[], estimate: number) => {
  const reported = results.map(result => (result.meta as { rows_written?: number }).rows_written);
  return reported.every(value => typeof value === "number") ? reported.reduce<number>((sum, n) => sum + n!, 0) : estimate;
};

export async function assertEmptyTarget(db: D1Database): Promise<void> {
  await layout(db);
  const row = await db.prepare(`SELECT CASE WHEN ${emptyTargetGuard()} THEN 1 ELSE 0 END AS empty_target`).first<{ empty_target: number }>();
  check(row?.empty_target === 1, "BACKUP_TARGET_NOT_EMPTY");
}
export async function clearChunks(db: D1Database): Promise<void> { await db.prepare("DELETE FROM backup_chunks").run(); }
/** Insertion has begun: the target may hold restored rows and can never be used for another backup. */
async function applyStarted(db: D1Database): Promise<boolean> {
  return !!await db.prepare("SELECT 1 AS started FROM backup_chunks WHERE state>0 LIMIT 1").first();
}

/** One file, already checked against its digest, becomes chunks of the target. Safe to repeat. */
export async function loadPart(db: D1Database, manifest: PartsManifest, index: number, bytes: Uint8Array): Promise<number> {
  const part = manifest.parts[index];
  const results = await db.batch([db.prepare(`INSERT OR REPLACE INTO backup_chunks(backup_id,seq,table_name,row_count,columns_json,rows_json)
    SELECT ?1, ?2+key, json_extract(value,'$.table'), json_array_length(value,'$.rows'),
      (SELECT columns.value FROM json_each(?3) columns WHERE columns.key=json_extract(entry.value,'$.table')), json_extract(value,'$.rows')
    FROM json_each(?4) entry`).bind(manifest.backupId, (index + 1) * 1000, JSON.stringify(manifest.columns), decoder.decode(bytes)),
    db.prepare("SELECT coalesce(sum(row_count),0) AS n, count(*) AS chunks FROM backup_chunks WHERE backup_id=? AND seq BETWEEN ? AND ?")
      .bind(manifest.backupId, (index + 1) * 1000, (index + 1) * 1000 + 999)]);
  const loaded = results[1].results[0] as { n: number; chunks: number };
  check(loaded.n === part.rowCount, "BACKUP_COUNTS_INVALID");
  return written(results.slice(0, 1), loaded.chunks * 2);
}

/** Older one-file backups, and tables changed by an upgrade: rows held by the Worker, written as chunks. */
async function writeChunks(db: D1Database, backupId: string, data: Data, firstSeq: number): Promise<void> {
  let seq = firstSeq, statements: D1PreparedStatement[] = [], size = 0;
  const send = async () => { if (statements.length) await db.batch(statements); statements = []; size = 0; };
  for (const [table, value] of Object.entries(data.tables)) {
    check(/^[a-z][a-z0-9_]*$/.test(table), "BACKUP_TABLE_INVALID");
    const columns = JSON.stringify(value.columns);
    let rows: string[] = [], bytes = 0;
    const flush = async () => {
      statements.push(db.prepare(`INSERT OR REPLACE INTO backup_chunks(backup_id,seq,table_name,row_count,columns_json,rows_json)
        VALUES(?,?,?,?,?,?)`).bind(backupId, seq++, table, rows.length, columns, `[${rows.join(",")}]`));
      size += bytes; rows = []; bytes = 0;
      if (size > 4 * MAX_BIND_BYTES) await send();
    };
    for (const row of value.rows) {
      const json = JSON.stringify(row), length = encoder.encode(json).byteLength + 1;
      if (rows.length && bytes + length > CHUNK_BYTES) await flush();
      rows.push(json); bytes += length;
    }
    // A table without rows still gets one empty chunk: "the backup has this table, and it is empty".
    if (rows.length || !value.rows.length) await flush();
  }
  await send();
}
export async function loadLegacy(db: D1Database, backupId: string, data: Data): Promise<void> {
  await clearChunks(db);
  await writeChunks(db, backupId, data, 1000);
}

/** After the last file: tables without rows, upgrades from an older schema, and the check that every table and column has a place. */
export async function finishLoading(db: D1Database, manifest: PartsManifest | null, backupId: string,
  upgrades: readonly BackupUpgrade[] = UPGRADES): Promise<void> {
  if (manifest) {
    const empty = Object.keys(manifest.columns).filter(table => manifest.recordCounts[table] === 0);
    await db.prepare(`INSERT OR REPLACE INTO backup_chunks(backup_id,seq,table_name,row_count,columns_json,rows_json)
      SELECT ?, 1+key, json_extract(value,'$[0]'), 0, json_extract(value,'$[1]'), '[]' FROM json_each(?)`)
      .bind(backupId, JSON.stringify(empty.map(table => [table, manifest.columns[table]]))).run();
    const counts = await db.prepare("SELECT table_name, sum(row_count) AS n FROM backup_chunks WHERE backup_id=? GROUP BY table_name")
      .bind(backupId).all<{ table_name: string; n: number }>();
    check(counts.results.length === Object.keys(manifest.columns).length
      && counts.results.every(row => manifest.recordCounts[row.table_name] === row.n), "BACKUP_COUNTS_INVALID");
    const steps = upgrades.filter(step => step.migration > manifest.schemaMigration);
    if (steps.length) {
      const names = [...new Set(steps.flatMap(step => { check(step.tables, "BACKUP_UPGRADE_TABLES_REQUIRED"); return step.tables; }))];
      const stored = await db.prepare(`SELECT table_name, columns_json, rows_json FROM backup_chunks
        WHERE backup_id=? AND table_name IN (SELECT value FROM json_each(?)) ORDER BY seq`).bind(backupId, JSON.stringify(names))
        .all<{ table_name: string; columns_json: string; rows_json: string }>();
      const data: Data = { tables: {} };
      for (const chunk of stored.results) {
        const table = data.tables[chunk.table_name] ??= { columns: JSON.parse(chunk.columns_json) as string[], rows: [] };
        for (const row of JSON.parse(chunk.rows_json) as Cell[][]) table.rows.push(row);
      }
      for (const step of steps) step.apply(data);
      check(Object.keys(data.tables).every(table => names.includes(table)), "BACKUP_UPGRADE_TABLES_REQUIRED");
      await db.prepare("DELETE FROM backup_chunks WHERE backup_id=? AND table_name IN (SELECT value FROM json_each(?))")
        .bind(backupId, JSON.stringify(names)).run();
      await writeChunks(db, backupId, data, 90_000_000);
    }
  }
  // Mapped by name: a table the backup lacks restores empty, a column it lacks takes the database default.
  // Anything the target does not have is refused, never dropped silently.
  const target = await layout(db);
  const carried = await db.prepare("SELECT table_name, min(columns_json) AS lo, max(columns_json) AS hi FROM backup_chunks WHERE backup_id=? GROUP BY table_name")
    .bind(backupId).all<{ table_name: string; lo: string; hi: string }>();
  for (const row of carried.results) {
    check(BACKUP_TABLES.includes(row.table_name), "BACKUP_TABLE_COVERAGE_MISMATCH");
    check(row.lo === row.hi && (JSON.parse(row.lo) as string[]).every(column => target.columns[row.table_name].includes(column)), "BACKUP_COLUMNS_MISMATCH");
  }
  if (manifest?.schemaMigration === CURRENT_MIGRATION) check(same(carried.results.map(row => row.table_name).sort(), [...BACKUP_TABLES].sort()), "BACKUP_TABLE_COVERAGE_MISMATCH");
}

/** D1 refuses to describe its own `_cf_` tables, so schema queries always name the tables. */
const TABLE_NAMES = BACKUP_TABLES.map(table => `'${table}'`).join(",");

/** Parents before children. Tables that point at themselves (or in a circle) must be inserted whole in one transaction. */
async function insertionOrder(db: D1Database): Promise<{ order: Map<string, number>; whole: Set<string>; indexes: Map<string, number> }> {
  const [links, indexRows] = await db.batch([
    db.prepare(`SELECT DISTINCT sm.name AS child, fk."table" AS parent FROM sqlite_master sm JOIN pragma_foreign_key_list(sm.name) fk
      WHERE sm.type='table' AND sm.name IN (${TABLE_NAMES})`),
    db.prepare("SELECT tbl_name AS name, count(*) AS n FROM sqlite_master WHERE type='index' GROUP BY tbl_name"),
  ]);
  const edges = links.results as { child: string; parent: string }[];
  const whole = new Set(edges.filter(edge => edge.child === edge.parent).map(edge => edge.child));
  const order = new Map<string, number>();
  let left: string[] = BACKUP_TABLES.slice(), level = 0;
  while (left.length) {
    const ready = left.filter(table => !edges.some(edge => edge.child === table && edge.parent !== table && !order.has(edge.parent)));
    // Two tables pointing at each other would need one shared transaction; a test keeps the schema free of that.
    check(ready.length, "BACKUP_FOREIGN_KEY_CYCLE");
    for (const table of ready) order.set(table, level);
    left = left.filter(table => !order.has(table)); level++;
  }
  return { order, whole, indexes: new Map((indexRows.results as { name: string; n: number }[]).map(row => [row.name, row.n])) };
}
async function chunksAt(db: D1Database, backupId: string, state: number): Promise<Chunk[]> {
  return (await db.prepare(`SELECT seq, table_name, row_count, octet_length(rows_json) AS bytes, columns_json
    FROM backup_chunks WHERE backup_id=? AND state=? ORDER BY seq`).bind(backupId, state).all<Chunk>()).results;
}

/** Inserts chunks until `maxWrites` D1 row writes (or about 4 MB) are used. True once every chunk is in. */
export async function applyChunks(db: D1Database, backupId: string, maxWrites: number, progress: Progress = async () => {}): Promise<boolean> {
  const waiting = await chunksAt(db, backupId, 0);
  if (!waiting.length) return true;
  const { order, whole, indexes } = await insertionOrder(db);
  waiting.sort((a, b) => order.get(a.table_name)! - order.get(b.table_name)! || (a.table_name < b.table_name ? -1 : a.table_name > b.table_name ? 1 : a.seq - b.seq));
  // Each unit is one transaction.
  const units: Chunk[][] = [];
  for (const chunk of waiting) {
    const last = units[units.length - 1];
    if (last && ((whole.has(chunk.table_name) && last[0].table_name === chunk.table_name)
      || (!whole.has(chunk.table_name) && !whole.has(last[0].table_name) && last.length < 40
        && last.reduce((sum, item) => sum + item.bytes, chunk.bytes) <= MAX_BIND_BYTES
        && last.reduce((sum, item) => sum + item.row_count, chunk.row_count) <= 2000))) last.push(chunk);
    else units.push([chunk]);
  }
  const estimateOf = (unit: Chunk[]) => unit.reduce((sum, chunk) => sum + chunk.row_count * (1 + (indexes.get(chunk.table_name) ?? 0)) + 1, 0);
  let first = !await applyStarted(db), used = 0, bytes = 0, finished = 0;
  for (const unit of units) {
    const estimate = estimateOf(unit);
    if (finished && (used + estimate > maxWrites || bytes > 4 * MAX_BIND_BYTES)) return false;
    const statements = [db.prepare("PRAGMA defer_foreign_keys = ON")];
    if (first) {
      // Emptiness is checked again inside the first writing transaction: malformed JSON aborts it before anything is deleted.
      statements.unshift(db.prepare(`SELECT CASE WHEN ${emptyTargetGuard()} THEN 1 ELSE json('') END AS empty_target`));
      for (const table of REPLACED_SEEDS) statements.push(db.prepare(`DELETE FROM ${identifier(table)}`));
      for (const table of OPTIONAL_SEEDS) statements.push(db.prepare(`DELETE FROM ${identifier(table)} WHERE EXISTS
        (SELECT 1 FROM backup_chunks WHERE backup_id=? AND table_name=?)`).bind(backupId, table));
    }
    for (const chunk of unit) {
      const columns = JSON.parse(chunk.columns_json) as string[];
      // Only the backup's own columns: the database fills a newer column with its default.
      // json_extract keeps each cell's type. A chunk another run already inserted is no longer at state 0 and adds nothing.
      if (chunk.row_count) statements.push(db.prepare(`INSERT INTO ${identifier(chunk.table_name)} (${columns.map(identifier).join(",")})
        SELECT ${columns.map((_, i) => `json_extract(value,'$[${i}]')`).join(",")}
        FROM json_each((SELECT rows_json FROM backup_chunks WHERE backup_id=? AND seq=? AND state=0))`).bind(backupId, chunk.seq));
      statements.push(db.prepare("UPDATE backup_chunks SET state=1 WHERE backup_id=? AND seq=? AND state=0").bind(backupId, chunk.seq));
    }
    const cost = written(await db.batch(statements), estimate);
    used += cost;
    await progress(cost);
    bytes += unit.reduce((sum, chunk) => sum + chunk.bytes, 0);
    first = false; finished++;
  }
  return true;
}

/** Compares inserted chunks with the database, row by row and column by column, about 6 MB per step. True once everything matches. */
export async function reconcileChunks(db: D1Database, backupId: string, progress: Progress = async () => {}): Promise<boolean> {
  const waiting = await chunksAt(db, backupId, 1);
  const keys = new Map<string, string[]>();
  if (waiting.length) {
    const rows = await db.prepare(`SELECT sm.name AS table_name, col.name AS name FROM sqlite_master sm JOIN pragma_table_info(sm.name) col
      WHERE sm.type='table' AND sm.name IN (${TABLE_NAMES}) AND col.pk>0 ORDER BY sm.name, col.pk`).all<{ table_name: string; name: string }>();
    for (const row of rows.results) keys.set(row.table_name, [...keys.get(row.table_name) ?? [], row.name]);
  }
  let bytes = 0;
  for (const chunk of waiting) {
    if (bytes > 6 * MAX_BIND_BYTES) return false;
    const columns = JSON.parse(chunk.columns_json) as string[], key = keys.get(chunk.table_name) ?? NATURAL_KEYS[chunk.table_name];
    check(key?.every(column => columns.includes(column)), "BACKUP_RECONCILIATION_FAILED");
    if (chunk.row_count) {
      const at = (column: string) => `json_extract(entry.value,'$[${columns.indexOf(column)}]')`;
      const match = await db.prepare(`SELECT count(*) AS n FROM json_each((SELECT rows_json FROM backup_chunks WHERE backup_id=? AND seq=?)) entry
        CROSS JOIN ${identifier(chunk.table_name)} stored WHERE ${balancedAnd([
          ...key.map(column => `stored.${identifier(column)} IS ${at(column)}`),
          ...columns.map(column => `stored.${identifier(column)} COLLATE BINARY IS ${at(column)}`)])}`)
        .bind(backupId, chunk.seq).first<{ n: number }>();
      check(match?.n === chunk.row_count, "BACKUP_RECONCILIATION_FAILED");
    }
    await progress(written([await db.prepare("UPDATE backup_chunks SET state=2 WHERE backup_id=? AND seq=?").bind(backupId, chunk.seq).run()], 1));
    bytes += chunk.bytes;
  }
  // Every row of the backup is there; equal totals mean nothing else is.
  const expected = (await db.prepare("SELECT table_name, sum(row_count) AS n, min(state) AS state FROM backup_chunks WHERE backup_id=? GROUP BY table_name")
    .bind(backupId).all<{ table_name: string; n: number; state: number }>()).results;
  check(expected.length > 0 && expected.every(row => row.state === 2), "BACKUP_RECONCILIATION_FAILED");
  for (let i = 0; i < expected.length; i += 50) {
    const group = expected.slice(i, i + 50);
    const counts = await db.batch(group.map(row => db.prepare(`SELECT count(*) AS n FROM ${identifier(row.table_name)}`)));
    check(group.every((row, index) => (counts[index].results[0] as { n: number }).n === row.n), "BACKUP_RECONCILIATION_FAILED");
  }
  return true;
}
