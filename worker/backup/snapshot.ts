import { BACKUP_COLUMNS } from "./schema-columns";
import { BACKUP_TABLES, CURRENT_MIGRATION, MIGRATION_NAME, SCHEMA_SQL, SCHEMA_VERSION, check, decoder, encoder,
  identifier, layout, same, sha256, validScope, type Scope } from "./portable-backup";

/**
 * Backup format 3: many small data files and one manifest.json that lists them.
 * D1 itself turns each table into chunks of JSON inside one transaction (backup_chunks), so the Worker never
 * parses rows: it only moves bytes, a few files per invocation. The work of one invocation therefore
 * stays the same as the data grows, which the Free plan's CPU limit needs.
 */
export const CHUNK_BYTES = 256 * 1024;
export const PART_BYTES = 1024 * 1024;
/** D1 refuses values over 2,000,000 bytes; a restore sends each file back as one value. */
export const MAX_PART_BYTES = 1_950_000;
const MAX_CHUNKS_PER_PART = 500;
const MAX_MANIFEST_BYTES = 1024 * 1024;

export interface BackupPart {
  name: string; rowCount: number;
  /** First and last backup_chunks.seq in the source database when the file was made. */
  chunks: [number, number];
  byteLength: number | null; sha256: string | null;
}
export interface PartsManifest {
  format: "CYBackupSet"; formatVersion: 3; backupId: string; appId: "cyweb"; appVersion: string;
  schemaVersion: string; schemaSha256: string; schemaMigration: string; createdAtUtc: string; sourceDatabaseEngine: "d1";
  workspaceScope: string; columns: Record<string, string[]>; recordCounts: Record<string, number>; totalRecordCount: number;
  parts: BackupPart[];
}
export const partName = (index: number) => `data-${String(index + 1).padStart(4, "0")}.json`;

/** Rows are grouped by rowid range so SQLite holds one chunk at a time; a row larger than a chunk is alone in its own. */
function stageSql(table: string, index: number): string {
  const row = `json_array(${BACKUP_COLUMNS[table].map(identifier).join(",")})`, name = identifier(table);
  return `INSERT INTO backup_chunks(backup_id,seq,table_name,row_count,rows_json)
    WITH sized AS (SELECT rowid AS r, octet_length(${row}) AS len FROM ${name}),
    placed AS (SELECT r, len, sum(len) OVER (ORDER BY r ROWS UNBOUNDED PRECEDING)/${CHUNK_BYTES} AS b FROM sized),
    ranges AS MATERIALIZED (SELECT min(r) AS lo, max(r) AS hi, count(*) AS n FROM placed
      GROUP BY b, CASE WHEN len>${CHUNK_BYTES} THEN r END)
    SELECT ?, ${(index + 1) * 100000}+row_number() OVER (ORDER BY lo), '${table}', n,
      (SELECT json_group_array(${row}) FROM ${name} WHERE rowid BETWEEN lo AND hi) FROM ranges`;
}

/** Takes the snapshot: every table in one D1 transaction. Returns the draft manifest; file sizes and digests are filled at upload. */
export async function stageSnapshot(db: D1Database, scope: Scope, event: { backupId: string; createdAtUtc: string }): Promise<PartsManifest> {
  validScope(scope);
  const source = await layout(db);
  const results = await db.batch([
    db.prepare(SCHEMA_SQL),
    db.prepare("DELETE FROM backup_chunks WHERE backup_id=?").bind(event.backupId),
    ...BACKUP_TABLES.map((table, index) => db.prepare(stageSql(table, index)).bind(event.backupId)),
    db.prepare(`SELECT seq, table_name, row_count, octet_length(rows_json) AS bytes FROM backup_chunks WHERE backup_id=? ORDER BY seq`)
      .bind(event.backupId),
  ]);
  check(JSON.stringify(results[0].results) === source.schema, "BACKUP_SCHEMA_CHANGED");
  const chunks = results[results.length - 1].results as { seq: number; table_name: string; row_count: number; bytes: number }[];
  const recordCounts: Record<string, number> = Object.fromEntries(BACKUP_TABLES.map(table => [table, 0]));
  const parts: BackupPart[] = [];
  let bytes = 0, inPart = 0, totalRecordCount = 0;
  for (const chunk of chunks) {
    // {"table":"...","rows":...} and its comma.
    const size = chunk.bytes + chunk.table_name.length + 22;
    check(size + 2 <= MAX_PART_BYTES, "BACKUP_ROW_TOO_LARGE");
    recordCounts[chunk.table_name] += chunk.row_count;
    totalRecordCount += chunk.row_count;
    if (!parts.length || bytes + size > PART_BYTES || inPart >= MAX_CHUNKS_PER_PART) {
      parts.push({ name: partName(parts.length), rowCount: 0, chunks: [chunk.seq, chunk.seq], byteLength: null, sha256: null });
      bytes = 2; inPart = 0;
    }
    const part = parts[parts.length - 1];
    part.rowCount += chunk.row_count; part.chunks[1] = chunk.seq;
    bytes += size; inPart++;
  }
  check(parts.length > 0 && parts.length <= 9999, "BACKUP_CAPACITY_EXCEEDED");
  return { format: "CYBackupSet", formatVersion: 3, backupId: event.backupId, appId: "cyweb", appVersion: scope.appVersion,
    schemaVersion: SCHEMA_VERSION, schemaSha256: await sha256(encoder.encode(source.schema)), schemaMigration: CURRENT_MIGRATION,
    createdAtUtc: event.createdAtUtc, sourceDatabaseEngine: "d1", workspaceScope: scope.workspaceScope,
    columns: source.columns, recordCounts, totalRecordCount, parts };
}

/** One data file, assembled from the staged chunks. The same chunks always give the same bytes. */
export async function readStagedPart(db: D1Database, backupId: string, part: BackupPart): Promise<Uint8Array> {
  const { results } = await db.prepare(`SELECT table_name, row_count, rows_json FROM backup_chunks
    WHERE backup_id=? AND seq BETWEEN ? AND ? ORDER BY seq`).bind(backupId, ...part.chunks)
    .all<{ table_name: string; row_count: number; rows_json: string }>();
  check(results.length > 0 && results.reduce((sum, chunk) => sum + chunk.row_count, 0) === part.rowCount, "BACKUP_STAGED_DATA_MISSING");
  return encoder.encode("[" + results.map(chunk => `{"table":"${chunk.table_name}","rows":${chunk.rows_json}}`).join(",") + "]");
}

export const manifestBytes = (manifest: PartsManifest) => encoder.encode(JSON.stringify(manifest));

/** Everything about the list of files is checked here; each file is then checked by its own digest. */
export function parsePartsManifest(bytes: Uint8Array, workspaceScope: string): PartsManifest {
  check(bytes.byteLength <= MAX_MANIFEST_BYTES, "BACKUP_CAPACITY_EXCEEDED");
  const m = JSON.parse(decoder.decode(bytes)) as PartsManifest;
  check(m?.format === "CYBackupSet" && m.formatVersion === 3 && m.appId === "cyweb" && m.sourceDatabaseEngine === "d1"
    && m.schemaVersion === SCHEMA_VERSION, "BACKUP_FORMAT_UNSUPPORTED");
  check(workspaceScope.trim().length > 0 && m.workspaceScope === workspaceScope, "BACKUP_SCOPE_MISMATCH");
  check(/^[a-f0-9-]{36}$/.test(m.backupId) && /^\d+\.\d+\.\d+$/.test(m.appVersion) && /^[a-f0-9]{64}$/.test(m.schemaSha256)
    && typeof m.schemaMigration === "string" && MIGRATION_NAME.test(m.schemaMigration)
    && new Date(m.createdAtUtc).toISOString() === m.createdAtUtc, "BACKUP_METADATA_INVALID");
  check(m.schemaMigration <= CURRENT_MIGRATION, "BACKUP_SCHEMA_NEWER");
  const tables = Object.keys(m.columns ?? {});
  for (const table of tables) {
    const columns = m.columns[table];
    check(/^[a-z][a-z0-9_]*$/.test(table) && Array.isArray(columns) && columns.length > 0 && new Set(columns).size === columns.length
      && columns.every(column => typeof column === "string" && /^[a-z][a-z0-9_]*$/.test(column)), "BACKUP_COLUMNS_INVALID");
  }
  if (m.schemaMigration === CURRENT_MIGRATION) {
    check(same([...tables].sort(), [...BACKUP_TABLES].sort()), "BACKUP_TABLE_COVERAGE_MISMATCH");
    for (const table of BACKUP_TABLES) check(same(m.columns[table], BACKUP_COLUMNS[table]), "BACKUP_COLUMNS_MISMATCH");
  }
  const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
  check(m.recordCounts && same(Object.keys(m.recordCounts).sort(), [...tables].sort()) && Object.values(m.recordCounts).every(count)
    && Object.values(m.recordCounts).reduce((sum, n) => sum + n, 0) === m.totalRecordCount, "BACKUP_COUNTS_INVALID");
  check(Array.isArray(m.parts) && m.parts.length > 0 && m.parts.every((part, index) => part?.name === partName(index)
    && count(part.rowCount) && count(part.byteLength) && part.byteLength! <= MAX_PART_BYTES && /^[a-f0-9]{64}$/.test(part.sha256 ?? ""))
    && m.parts.reduce((sum, part) => sum + part.rowCount, 0) === m.totalRecordCount, "BACKUP_COUNTS_INVALID");
  return m;
}
