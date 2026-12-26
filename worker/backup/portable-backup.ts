import { nonSeedRowCondition } from "../../shared/backup-migration-seeds";
import { ERP_EXTRA_REGIONS, TAIWAN_REGIONS } from "../../shared/taiwan-regions";
// App-owned portable snapshot foundation. Guarded isolated rehearsal only; no live overwrite.
import {upgradeV1,v1Columns,v1Tables,V1_LEVEL} from "./legacy-v1";
import { BACKUP_COLUMNS } from "./schema-columns";
import { MAX_OBJECT_BYTES } from "./storage-guard";
export const BACKUP_TABLES = Object.keys(BACKUP_COLUMNS).sort();
/**
 * The latest migration in migrations/ (file name without .sql). Bump it with every migration; a test
 * keeps it in step. A backup records it, and a restore maps its data by table and column name.
 */
export const CURRENT_MIGRATION = "0118_supplier_erp_sync";
/**
 * Only for a migration that changes what existing data means (moves, renames, drops or recomputes
 * values). New tables, new columns with a default, new indexes and wider checks need nothing here:
 * a missing table restores empty and a missing column takes the database default. Each step runs on
 * a backup taken before its migration, in order, before the column-name restore.
 */
/**
 * 0091 on backup data, same rules as the migration: every receipt becomes an inspection (counted = passed = quantity),
 * every active receipt also a stock-in numbered MI + yyyymmdd + 3-digit sequence by date, consumption moves to the
 * stock-in and statement lines point at the stock-in items. Ids are kept (inspection / stock-in id = receipt id).
 */
function upgradeOutsourcingFlowV2(data: Data): void {
  if (data.tables.outsourcing_inspections?.rows.length || data.tables.outsourcing_stock_ins?.rows.length) return;
  const get = (table: TableData | undefined, row: Cell[], name: string): Cell => row[table!.columns.indexOf(name)];
  const receipts = data.tables.outsourcing_receipts, receiptItems = data.tables.outsourcing_receipt_items;
  const build = (name: string, rows: Record<string, Cell>[]) => {
    const columns = [...BACKUP_COLUMNS[name]];
    data.tables[name] = { columns, rows: rows.map(r => columns.map(c => r[c] ?? null)) };
  };
  const inspections: Record<string, Cell>[] = [], inspectionItems: Record<string, Cell>[] = [];
  const stockIns: Record<string, Cell>[] = [], stockInItems: Record<string, Cell>[] = [];
  const activeReceipts = new Set<Cell>();
  if (receipts && receiptItems) {
    const seq = new Map<string, number>();
    for (const row of [...receipts.rows].sort((a, b) => Number(get(receipts, a, "id")) - Number(get(receipts, b, "id")))) {
      const id = get(receipts, row, "id"), date = String(get(receipts, row, "received_date")), cancelled = get(receipts, row, "cancelled_at");
      inspections.push({ id, outsourcing_order_id: get(receipts, row, "outsourcing_order_id"), inspected_date: date, note: get(receipts, row, "note"),
        cancelled_at: cancelled, source_receipt_id: id, created_at: get(receipts, row, "created_at"), created_by: get(receipts, row, "created_by") });
      if (cancelled !== null) continue;
      activeReceipts.add(id);
      const next = (seq.get(date) ?? 0) + 1; seq.set(date, next);
      stockIns.push({ id, stock_in_ref: "MI" + date.replace(/-/g, "") + String(next).padStart(3, "0"), outsourcing_order_id: get(receipts, row, "outsourcing_order_id"),
        stock_in_date: date, erp_no: get(receipts, row, "erp_no"), note: get(receipts, row, "note"), cancelled_at: null,
        created_at: get(receipts, row, "created_at"), created_by: get(receipts, row, "created_by") });
    }
    for (const row of receiptItems.rows) {
      const g = (name: string) => get(receiptItems, row, name), quantity = g("quantity"), receipt = g("receipt_id");
      inspectionItems.push({ id: g("id"), inspection_id: receipt, order_product_id: g("order_product_id"), item_id: g("item_id"), unit: g("unit"),
        counted_qty: quantity, passed_qty: quantity, rework_qty: 0, deducted_qty: 0, rework_returned_qty: 0, deduction_mode: null, deduction_value: null, reason: null, sort_order: g("sort_order") });
      if (!activeReceipts.has(receipt)) continue;
      stockInItems.push({ id: g("id"), stock_in_id: receipt, inspection_item_id: g("id"), order_product_id: g("order_product_id"), item_id: g("item_id"),
        passed_qty: quantity, deducted_qty: 0, bom_recipe_id: g("bom_recipe_id"), unit: g("unit"), pricing_unit: g("pricing_unit"), unit_price: g("unit_price"),
        deduction_amount: 0, sort_order: g("sort_order") });
    }
  }
  build("outsourcing_inspections", inspections); build("outsourcing_inspection_items", inspectionItems);
  build("outsourcing_stock_ins", stockIns); build("outsourcing_stock_in_items", stockInItems);
  const lines = data.tables.outsourcing_statement_lines;
  if (lines) { const at = lines.columns.indexOf("receipt_item_id"); if (at >= 0) lines.columns[at] = "stock_in_item_id"; }
  const adjustments = data.tables.outsourcing_statement_adjustments;
  if (adjustments && !adjustments.columns.includes("source_stock_in_item_id")) { adjustments.columns.push("source_stock_in_item_id"); adjustments.rows.forEach(row => row.push(null)); }
  const movements = data.tables.contractor_stock_movements;
  if (movements) {
    if (!movements.columns.includes("stock_in_id")) { movements.columns.push("stock_in_id"); movements.rows.forEach(row => row.push(null)); }
    const receipt = movements.columns.indexOf("receipt_id"), stock = movements.columns.indexOf("stock_in_id");
    for (const row of movements.rows) if (row[receipt] !== null && activeReceipts.has(row[receipt])) { row[stock] = row[receipt]; row[receipt] = null; }
  }
}
/**
 * 0083 on backup data (same rules as the migration, in the same order): 建檔 records for the four assignment fields without a
 * record on or before the hire date, a 建檔 status record for an employee without any, then every employee's master columns set to
 * the projection as of the Taipei date of the restore. Existing records are never changed.
 */
function upgradeHrCurrentValues(data: Data): void {
  const employees = data.tables.hr_employees;
  if (!employees?.rows.length) return;
  const at = (table: TableData, name: string) => table.columns.indexOf(name);
  const need = ["id", "status", "hire_date", "created_at"].map(name => at(employees, name));
  if (need.some(i => i < 0)) return;
  const [iId, iStatus, iHire, iCreated] = need, iBy = at(employees, "created_by");
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const ensure = (name: string): TableData => data.tables[name] ??= { columns: [...BACKUP_COLUMNS[name]], rows: [] };
  const statusTable = ensure("hr_status_changes"), assignmentTable = ensure("hr_assignment_changes");
  const readRows = (table: TableData) => table.rows.map(row => Object.fromEntries(table.columns.map((c, i) => [c, row[i]])) as Record<string, Cell>);
  const statuses = readRows(statusTable), assignments = readRows(assignmentTable);
  const nextId = (rows: Record<string, Cell>[]) => rows.reduce((n, r) => Math.max(n, Number(r.id) || 0), 0) + 1;
  let statusId = nextId(statuses), assignmentId = nextId(assignments);
  const push = (table: TableData, rows: Record<string, Cell>[], record: Record<string, Cell>) => {
    rows.push(record); table.rows.push(table.columns.map(c => record[c] ?? null));
  };
  const fields = ["store_id", "job_title_id", "employment_type", "schedule_mode"].filter(f => at(employees, f) >= 0);
  const hireOf = (row: Cell[]) => row[iHire] ? String(row[iHire]) : new Date(Date.parse(String(row[iCreated])) + 8 * 3600_000).toISOString().slice(0, 10);
  const byEmployee = <T extends Record<string, Cell>>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = String(r.employee_id); (m.get(k) ?? m.set(k, []).get(k)!).push(r); } return m; };
  const ledger = (rows: Record<string, Cell>[]) => [...rows].sort((a, b) => String(a.effective_date).localeCompare(String(b.effective_date)) || Number(a.id) - Number(b.id));
  const latest = (rows: Record<string, Cell>[]) => ledger(rows.filter(r => String(r.effective_date) <= today)).at(-1);
  // (a) and (b): from the master columns as they are before the projection.
  for (const row of employees.rows) {
    const employee = String(row[iId]), hire = hireOf(row), created = String(row[iCreated]), by = iBy >= 0 ? row[iBy] : null;
    const own = assignments.filter(r => String(r.employee_id) === employee);
    for (const field of fields) {
      const value = row[at(employees, field)];
      if (value === null || value === undefined || own.some(r => r.field === field && String(r.effective_date) <= hire)) continue;
      push(assignmentTable, assignments, { id: assignmentId++, employee_id: Number(employee), field, effective_date: hire, previous_value: null, next_value: String(value), reason: "建檔", handled_by: by, created_at: created });
    }
    if (!statuses.some(r => String(r.employee_id) === employee))
      push(statusTable, statuses, { id: statusId++, employee_id: Number(employee), effective_date: hire, previous_status: row[iStatus], next_status: row[iStatus], reason: "建檔", handled_by: by, created_at: created });
  }
  // (c): the projection as of today.
  const statusBy = byEmployee(statuses), assignmentBy = byEmployee(assignments), iTermDate = at(employees, "termination_date"), iTermReason = at(employees, "termination_reason");
  for (const row of employees.rows) {
    const employee = String(row[iId]), ownStatus = statusBy.get(employee) ?? [], ownAssign = assignmentBy.get(employee) ?? [];
    const first = ledger(ownStatus)[0], current = latest(ownStatus);
    row[iStatus] = current ? current.next_status : first ? first.previous_status : row[iStatus];
    for (const field of fields) {
      const own = ownAssign.filter(r => r.field === field), now = latest(own), start = ledger(own)[0];
      const value = now ? now.next_value : start ? start.previous_value ?? start.next_value : null;
      if (value !== null && value !== undefined) row[at(employees, field)] = field === "store_id" || field === "job_title_id" ? Number(value) : value;
    }
    const pending = ownStatus.some(r => r.next_status === "terminated" && String(r.effective_date) > today);
    if (row[iStatus] !== "terminated" && !pending) { if (iTermDate >= 0) row[iTermDate] = null; if (iTermReason >= 0) row[iTermReason] = null; }
  }
}
const UPGRADES: { migration: string; apply: (data: Data) => void }[] = [
  // 0046: the single customers.fax column becomes customer_phones rows of kind FAX.
  { migration: "0046_customer_fax_rows_visit_subject", apply: data => {
    const customers = data.tables.customers, phones = data.tables.customer_phones;
    if (!customers?.columns.includes("fax") || !phones) return;
    if (!phones.columns.includes("kind")) { phones.columns.push("kind"); phones.rows.forEach(row => row.push("PHONE")); }
    const c = (name: string) => customers.columns.indexOf(name), p = (name: string) => phones.columns.indexOf(name);
    let next = phones.rows.reduce((max, row) => Math.max(max, Number(row[p("id")]) || 0), 0);
    for (const row of customers.rows) {
      const fax = typeof row[c("fax")] === "string" ? (row[c("fax")] as string).trim() : "";
      if (!fax) continue;
      const added: Cell[] = phones.columns.map(() => null);
      added[p("id")] = ++next; added[p("customer_id")] = row[c("id")]; added[p("phone_number")] = fax; added[p("sort_order")] = 0;
      added[p("kind")] = "FAX"; added[p("created_at")] = row[c("updated_at")]; added[p("updated_at")] = row[c("updated_at")];
      phones.rows.push(added);
    }
    const at = c("fax");
    customers.columns.splice(at, 1);
    customers.rows.forEach(row => row.splice(at, 1));
  } },
  // 0047: notes gained an important flag (older notes were all important); regions became fixed
  // (shared/taiwan-regions.ts), so an older backup without regions takes the seeded list.
  { migration: "0047_customer_regions_status_lights", apply: data => {
    // Every note in an older backup was a 重要註記.
    const notes = data.tables.customer_notes;
    if (notes && !notes.columns.includes("is_important")) { notes.columns.push("is_important"); notes.rows.forEach(row => row.push(1)); }
    const regions = data.tables.regions;
    if (regions?.rows.length) return;
    const columns = ["code", "group_code", "id", "is_active", "name", "sort_order"];
    data.tables.regions = { columns, rows: TAIWAN_REGIONS.map((row, i) => [row.code, row.group, i + 1, 1, row.name, i + 1]) };
  } },
  // 0048: 正常 is pinned first and 已歇業 last, as the migration does by name.
  { migration: "0048_customer_status_pin", apply: data => {
    const statuses = data.tables.customer_statuses;
    if (!statuses || statuses.columns.includes("pin")) return;
    const name = statuses.columns.indexOf("name");
    statuses.columns.push("pin");
    statuses.rows.forEach(row => row.push(row[name] === "正常" ? "TOP" : row[name] === "已歇業" ? "BOTTOM" : null));
  } },
  // 0062 reconstructs unused one-shot outsourcing tables as batch ledger/settlement.
  // Keep every other business record intact; an unexpected populated old ledger
  // must not be silently erased from a historic portable backup.
  { migration: "0062_outsourcing_flow", apply: data => {
    const obsolete = ["outsourcing_order_parts","outsourcing_pricing_items","outsourcing_pricings"];
    const recreated = ["outsourcing_orders","outsourcing_receipts","outsourcing_receipt_items","contractor_stock_movements"];
    for (const table of [...obsolete,...recreated]) {
      const previous=data.tables[table];
      check(!previous || previous.rows.length===0,"BACKUP_OUTSOURCING_LEGACY_RECORDS_UNSUPPORTED");
      delete data.tables[table];
    }
    // The migration also adds a defaulted billing_method to contractors;
    // absence of the old backup column intentionally uses SQLite's default.
  } },
  // 0063: 學歷 graduation month becomes the end of a start～end period; 學位 is dropped.
  { migration: "0063_hr_history_periods", apply: data => {
    const edu = data.tables.hr_education;
    if (edu && edu.columns.includes("graduation_month")) {
      const grad = edu.columns.indexOf("graduation_month"), degree = edu.columns.indexOf("degree");
      const keep = edu.columns.map((_, i) => i).filter(i => i !== grad && i !== degree);
      edu.rows = edu.rows.map(row => [...keep.map(i => row[i]), null, row[grad]]);
      edu.columns = [...keep.map(i => edu.columns[i]), "start_month", "end_month"];
    }
  } },
  // 0066: 自訂中國貨 lines with a 規格 (出版社/作者) move to the 書籍 block ("OTHER"), split in 出版社 and 作者.
  { migration: "0066_ordering_cn_custom_sections", apply: data => {
    const lines = data.tables.ordering_lines, orders = data.tables.ordering_orders, sources = data.tables.ordering_sources;
    if (!lines || !orders || !sources) return;
    const col = (t: { columns: string[] }, name: string) => t.columns.indexOf(name);
    const custom = new Set(sources.rows.filter(r => r[col(sources, "kind")] === "CN_CUSTOM").map(r => r[col(sources, "id")]));
    const orderIds = new Set(orders.rows.filter(r => custom.has(r[col(orders, "source_id")])).map(r => r[col(orders, "id")]));
    if (!lines.columns.includes("publisher")) { lines.columns.push("publisher", "author"); lines.rows.forEach(row => row.push("", "")); }
    const section = col(lines, "section"), spec = col(lines, "spec"), order = col(lines, "order_id"), publisher = col(lines, "publisher"), author = col(lines, "author");
    for (const row of lines.rows) {
      const text = row[spec];
      if (!orderIds.has(row[order]) || row[section] !== "" || typeof text !== "string" || text === "") continue;
      const at = text.indexOf("/");
      row[section] = "OTHER"; row[publisher] = (at < 0 ? text : text.slice(0, at)).trim(); row[author] = at < 0 ? "" : text.slice(at + 1).trim(); row[spec] = "";
    }
  } },
  { migration: "0069_item_cost_tax_modes", apply: data => {
    const items = data.tables.items;
    const column = items?.columns.indexOf("cost_tax_mode") ?? -1;
    if (column >= 0) for (const row of items.rows) if (row[column] === "none") row[column] = null;
  } },
  {migration:"0077_bot_deliveries",apply:data=>{
    if(data.tables.bot_deliveries)return;
    const drafts=data.tables.bot_drafts,items=data.tables.bot_draft_items;
    if(!drafts||!items)return;
    const columns=["id","bot_id","event_ref","write_key","kind","title","body","sent_at","platform","publication_url","approval_source","approval_note","draft_id","item_id","session_id"];
    const get=(table:typeof drafts,row:Cell[],key:string)=>row[table.columns.indexOf(key)];
    const byId=new Map(drafts.rows.map(row=>[get(drafts,row,"id"),row]));
    const rows:Cell[][]=[];
    for(const item of items.rows){
      const draft=byId.get(get(items,item,"draft_id")),at=get(items,item,"sent_at");
      if(!draft||!at||!["post","patrol"].includes(String(get(drafts,draft,"kind"))))continue;
      const id=get(items,item,"id");rows.push([rows.length+1,get(drafts,draft,"bot_id"),"legacy-item-"+id,"",get(drafts,draft,"kind"),get(items,item,"title"),get(items,item,"body"),at,"","","cyweb","",get(drafts,draft,"id"),id,null]);
    }
    data.tables.bot_deliveries={columns,rows};
  }},
  // Historic portable backups use completed visits, not per-machine completion.
  // Upgrade data by table+column names before restoring to the 0080 schema.
  { migration: "0080_store_maintenance_per_machine", apply: data => {
    const visits=data.tables.store_maintenance_visits, plans=data.tables.store_equipment_plans;
    if(!visits||!plans)return;
    const col=(table:{columns:string[]},name:string)=>table.columns.indexOf(name);
    const vId=col(visits,"id"),vDone=col(visits,"completed"),
      vDate=col(visits,"completion_date"),vNote=col(visits,"note"),
      pVisit=col(plans,"visit_id"),pActive=col(plans,"active"),pRetained=col(plans,"retained");
    if([vId,vDone,vDate,vNote,pVisit,pActive].some(x=>x<0))return;
    const previous=new Map(visits.rows.map(row=>[String(row[vId]),row]));
    for(const field of ["completed","completion_date","note"]){
      if(!plans.columns.includes(field)){plans.columns.push(field);plans.rows.forEach(row=>row.push(field==="completed"?0:field==="note"?"":null));}
    }
    const pCompleted=col(plans,"completed"),pDate=col(plans,"completion_date"),pNote=col(plans,"note");
    for(const row of plans.rows){
      const visit=previous.get(String(row[pVisit]));
      if(!visit||Number(visit[vDone])!==1||Number(row[pActive])!==1&&!(pRetained>=0&&Number(row[pRetained])===1))continue;
      row[pCompleted]=1;row[pDate]=visit[vDate];row[pNote]=visit[vNote];
    }
  } },
  { migration: "0083_hr_current_values", apply: upgradeHrCurrentValues },
  { migration: "0087_hr_roster_text", apply: data=>{
    if(data.tables.hr_roster_text_defaults)return;
    const stores=data.tables.hr_stores, rows:Cell[][]=[];
    if(stores){const id=stores.columns.indexOf("id"),rule=stores.columns.indexOf("rules_template"),at=stores.columns.indexOf("updated_at");
     if(id>=0&&rule>=0&&at>=0)for(const r of stores.rows)if(typeof r[rule]==="string"&&String(r[rule]).trim())rows.push([rows.length+1,"rule",JSON.stringify([r[id]]),r[rule],r[at]]);
    }
    data.tables.hr_roster_text_defaults={columns:[...BACKUP_COLUMNS.hr_roster_text_defaults],rows};
  } },
  // 0091: 交貨批次拆成收回驗收＋入庫單（與 migration 同一套轉換：有效批次各一張入庫單、已取消批次只留驗收）。
  { migration: "0091_outsourcing_flow_v2", apply: upgradeOutsourcingFlowV2 },
  { migration: "0092_item_erp_sync", apply: data => {
    const items = data.tables.items;
    if (!items || data.tables.item_erp_detail_checks) return;
    const id = items.columns.indexOf("id");
    data.tables.item_erp_detail_checks = {
      columns: [...BACKUP_COLUMNS.item_erp_detail_checks],
      rows: items.rows.map(row => ["","","",row[id]]),
    };
  } },
  { migration: "0112_worklog_optional_scoring", apply: data => {
    const logs=data.tables.work_logs;
    const index=logs?.columns.indexOf("work_log_ref")??-1;
    if(index<0)return;
    logs.columns.splice(index,1);
    for(const row of logs.rows)row.splice(index,1);
  } },
  // 0115: each entry's single platform becomes its first platform link (same copy as the migration).
  { migration: "0115_worklog_platform_multi_color", apply: data => {
    const entries=data.tables.work_log_entries;
    if(!entries||data.tables.work_log_entry_platforms)return;
    const id=entries.columns.indexOf("id"),platform=entries.columns.indexOf("platform_id");
    if(id<0||platform<0)return;
    const columns=[...BACKUP_COLUMNS.work_log_entry_platforms];
    const rows=entries.rows.filter(row=>row[platform]!=null).map(row=>{
      const link:Record<string,Cell>={work_log_entry_id:row[id],work_log_platform_id:row[platform],sort_order:0};
      return columns.map(column=>link[column]);
    });
    data.tables.work_log_entry_platforms={columns,rows};
  } },
  // 0117: three regions for ERP 通路別 (嘉義縣/市、網路、國際) join the 22 counties, as the migration inserts them.
  { migration: "0117_customer_erp_sync_codes", apply: data => {
    const regions = data.tables.regions;
    if (!regions?.rows.length) return;
    const index = (name: string) => regions.columns.indexOf(name);
    const codes = new Set(regions.rows.map(row => row[index("code")]));
    for (const region of ERP_EXTRA_REGIONS) {
      if (codes.has(region.code)) continue;
      const cells: Record<string, Cell> = { id: region.id, code: region.code, name: region.name, group_code: region.group, sort_order: region.sortOrder, is_active: 1 };
      regions.rows.push(regions.columns.map(column => cells[column] ?? null));
    }
  } },
];
// Operational queue, heartbeat and revocable credential hashes are intentionally
// excluded from durable backup (also the ERP 關閉／暫停 request and BOT ingest token).
// After recovery a Super Admin reissues the ERP Agent and BOT tokens.
// The ERP sales history (進貨輔助, 2026-10-21) is copied from SMART ERP, which stays its source:
// it is rebuilt by running 進貨輔助 again, and is far larger than this snapshot allows.
// 薪資匯款帳戶 hr_bank_accounts／hr_bank_account_changes are durable (as 身分證字號 is); hr_bank_directory is the official bank list, downloaded again.
// 價格觀測室通知 (price_desk_alerts) is resent whole by 價格觀測室 every 10 minutes; who has seen which alert is only a convenience.
const EPHEMERAL_TABLES = ["erp_item_queries", "item_erp_sync_pages", "customer_erp_sync_pages", "supplier_erp_sync_pages", "erp_query_duration_stats", "erp_item_agent_status", "erp_item_agent_credentials", "erp_item_agent_control",
  "erp_sales_daily", "erp_sales_days", "erp_sales_items", "bot_ingest_credentials", "bot_review_push_settings", "bot_review_push_outbox", "bot_review_image_deletions", "bot_review_images", "bot_delivery_images",
  "price_desk_alerts", "price_desk_alert_reads", "hr_bank_directory"] as const;
const ALL_TABLES = [...BACKUP_TABLES, "backup_copies", "backup_sets", ...EPHEMERAL_TABLES].sort();
function balancedAnd(items:string[]):string {
  if(items.length===0)return "1=1";
  if(items.length===1)return items[0];
  const mid=Math.floor(items.length/2);
  return "("+balancedAnd(items.slice(0,mid))+" AND "+balancedAnd(items.slice(mid))+")";
}
function emptyTargetGuard() {
  return balancedAnd(ALL_TABLES.map(table => "NOT (" + nonSeedRowCondition(table) + ")"));
}

// One SELECT reads every table (a single consistent snapshot); restore inserts in
// bounded JSON chunks inside one batch, so the limits are memory, not statement count.
const MAX_ROWS = 100_000;
const MAX_BYTES = MAX_OBJECT_BYTES;
const RESTORE_CHUNK_BYTES = 512 * 1024;
const SCHEMA_VERSION = "0007_retired_entity_ids";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
type Cell = string | number | null;
interface TableData { columns: string[]; rows: Cell[][] }
interface Data { tables: Record<string, TableData> }
interface Scope { workspaceScope: string; appVersion: string }
interface Manifest {
  format: "CYBackupSet"; formatVersion: 1 | 2; backupId: string; appId: "cyweb"; appVersion: string;
  schemaVersion: string; schemaSha256: string; createdAtUtc: string; sourceDatabaseEngine: "d1";
  /** formatVersion 2: the last migration the source database had (formatVersion 1: identified by schemaSha256). */
  schemaMigration?: string;
  workspaceScope: string; recordCounts: Record<string, number>; totalRecordCount: number;
  dataObjectName: "data.json"; dataSha256: string; dataByteLength: number;
}
export interface PortableBackup { manifestBytes: Uint8Array; dataBytes: Uint8Array }
export interface BackupStorageProvider {
  putObject(key: string, bytes: Uint8Array): Promise<void>;
  getObject(key: string): Promise<Uint8Array | null>;
  listObjects(prefix: string): Promise<{ key: string; byteSize: number; versionToken?: string }[]>;
  deleteObject(key: string, versionToken?: string): Promise<void>;
}
function check(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}
function identifier(value: string): string {
  check(/^[a-z][a-z0-9_]*$/.test(value), "BACKUP_IDENTIFIER_INVALID");
  return `"${value}"`;
}
function same(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && a.every((byte, index) => byte === b[index]);
}
function validScope(scope: Scope): void {
  check(typeof scope.workspaceScope === "string" && scope.workspaceScope.trim().length > 0, "BACKUP_SCOPE_REQUIRED");
  check(/^\d+\.\d+\.\d+$/.test(scope.appVersion), "BACKUP_APP_VERSION_INVALID");
}
export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}
const SCHEMA_SQL = `SELECT type, name, tbl_name, sql FROM sqlite_master
  WHERE tbl_name != 'd1_migrations' AND tbl_name != 'program_catalog_state'
    AND tbl_name NOT GLOB 'sqlite_*' AND tbl_name NOT GLOB '_cf_*' ORDER BY type, name`;
async function layout(db: D1Database): Promise<{ schema: string; columns: Record<string, string[]> }> {
  const result = await db.prepare(SCHEMA_SQL).all<{ type: string; name: string }>();
  const tables = result.results.filter(row => row.type === "table").map(row => row.name).sort();
  check(same(tables, ALL_TABLES), "BACKUP_TABLE_COVERAGE_MISMATCH");
  const columnResult = await db.prepare(`SELECT sm.name AS table_name, col.name AS name FROM sqlite_master sm
    JOIN pragma_table_info(sm.name) col WHERE sm.type='table' AND sm.name IN (${BACKUP_TABLES.map(t => `'${t}'`).join(",")})`)
    .all<{ table_name: string; name: string }>();
  const columns = columnResult.results;
  for (const table of BACKUP_TABLES) check(same(columns.filter(row => row.table_name === table).map(row => row.name).sort(), BACKUP_COLUMNS[table]), "BACKUP_COLUMNS_MISMATCH");
  return { schema: JSON.stringify(result.results), columns: BACKUP_COLUMNS };
}
// One statement per table, one row per record: no table-sized JSON cell (D1 caps a value
// at 2 MB) and no compound SELECT (D1 caps its terms). The batch is a single transaction.
const DATA_SQL = BACKUP_TABLES.map(table =>
  `SELECT json_array(${BACKUP_COLUMNS[table].map(identifier).join(",")}) AS row_json FROM ${identifier(table)} LIMIT ${MAX_ROWS + 1}`);
function validCell(cell: unknown): boolean {
  return cell === null || typeof cell === "string" || (typeof cell === "number" && Number.isFinite(cell)
    && (Number.isInteger(cell) ? Number.isSafeInteger(cell) : true));
}
function canonicalData(data: Data): Uint8Array {
  // Preserve JSON lexical order without serializing each row on every comparison.
  for (const table of BACKUP_TABLES) {
    const keyed = data.tables[table].rows.map(row => ({ row, key: JSON.stringify(row) }));
    keyed.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    data.tables[table].rows = keyed.map(entry => entry.row);
  }
  return encoder.encode(JSON.stringify(data));
}
export async function exportPortableBackup(db: D1Database, scope: Scope, event?: { backupId: string; createdAtUtc: string }): Promise<PortableBackup & { manifest: Manifest }> {
  validScope(scope);
  const target = await layout(db);
  // Every data table is read in one D1 transaction; no provider-specific re-export.
  const results = await db.batch([
    db.prepare(SCHEMA_SQL),
    ...DATA_SQL.map(sql => db.prepare(sql)),
  ]);
  check(JSON.stringify(results[0].results) === target.schema, "BACKUP_SCHEMA_CHANGED");
  const data: Data = { tables: {} }, recordCounts: Record<string, number> = {};
  check(results.length === BACKUP_TABLES.length + 1, "BACKUP_TABLE_COVERAGE_MISMATCH");
  let totalRecordCount = 0;
  BACKUP_TABLES.forEach((table, index) => {
    const columns = target.columns[table], records = results[index + 1].results as { row_json: string }[];
    totalRecordCount += records.length;
    check(totalRecordCount <= MAX_ROWS, "BACKUP_CAPACITY_EXCEEDED");
    const rows = records.map(record => JSON.parse(record.row_json) as Cell[]);
    check(rows.every(row => Array.isArray(row) && row.length === columns.length && row.every(validCell)), "BACKUP_UNSUPPORTED_CELL");
    data.tables[table] = { columns, rows };
    recordCounts[table] = rows.length;
  });
  const dataBytes = canonicalData(data);
  check(dataBytes.byteLength <= MAX_BYTES, "BACKUP_CAPACITY_EXCEEDED");
  const manifest: Manifest = {
    format: "CYBackupSet", formatVersion: 2, backupId: event?.backupId ?? crypto.randomUUID(), appId: "cyweb", appVersion: scope.appVersion,
    schemaVersion: SCHEMA_VERSION, schemaSha256: await sha256(encoder.encode(target.schema)), schemaMigration: CURRENT_MIGRATION,
    createdAtUtc: event?.createdAtUtc ?? new Date().toISOString(), sourceDatabaseEngine: "d1", workspaceScope: scope.workspaceScope,
    recordCounts, totalRecordCount, dataObjectName: "data.json", dataSha256: await sha256(dataBytes), dataByteLength: dataBytes.byteLength,
  };
  return { manifest, manifestBytes: encoder.encode(JSON.stringify(manifest)), dataBytes };
}
const MIGRATION_NAME = /^\d{4}_[a-z0-9_]+$/;
/** The migration a backup's data is at: recorded (v2), or the 0045 layout v1 backups are brought to. */
const backupLevel = (manifest: Manifest) => manifest.formatVersion === 1 ? V1_LEVEL : manifest.schemaMigration!;
export async function verifyPortableBackup(bundle: PortableBackup, workspaceScope: string): Promise<{ manifest: Manifest; data: Data }> {
  return verifyRange(bundle, workspaceScope, 0, MAX_ROWS);
}
// A checkpoint never exposes data as restorable. Each pass still checks the complete
// content digest, manifest, table inventory and counts before accepting any row range.
export async function verifyBackupBatch(bundle: PortableBackup, workspaceScope: string, start: number) {
  const size = 50000;
  check(start === 0 || start === size, "BACKUP_COUNTS_INVALID");
  const { manifest } = await verifyRange(bundle, workspaceScope, start, start + size);
  check(start === 0 || start < manifest.totalRecordCount, "BACKUP_COUNTS_INVALID");
  return { manifest, next: manifest.totalRecordCount > start + size ? start + size : null };
}
async function verifyRange(bundle: PortableBackup, workspaceScope: string, start: number, end: number) {
  check(bundle.manifestBytes.byteLength <= 65536 && bundle.dataBytes.byteLength <= MAX_BYTES, "BACKUP_CAPACITY_EXCEEDED");
  const manifest = JSON.parse(decoder.decode(bundle.manifestBytes)) as Manifest;
  check(manifest?.format === "CYBackupSet" && (manifest.formatVersion === 1 || manifest.formatVersion === 2) && manifest.appId === "cyweb"
    && manifest.sourceDatabaseEngine === "d1" && manifest.schemaVersion === SCHEMA_VERSION
    && manifest.dataObjectName === "data.json", "BACKUP_FORMAT_UNSUPPORTED");
  check(typeof workspaceScope === "string" && workspaceScope.trim().length > 0 && manifest.workspaceScope === workspaceScope, "BACKUP_SCOPE_MISMATCH");
  check(/^[a-f0-9-]{36}$/.test(manifest.backupId) && /^\d+\.\d+\.\d+$/.test(manifest.appVersion)
    && /^[a-f0-9]{64}$/.test(manifest.schemaSha256) && new Date(manifest.createdAtUtc).toISOString() === manifest.createdAtUtc, "BACKUP_METADATA_INVALID");
  if (manifest.formatVersion === 2) check(typeof manifest.schemaMigration === "string" && MIGRATION_NAME.test(manifest.schemaMigration), "BACKUP_METADATA_INVALID");
  // A backup from a newer schema than this code cannot be mapped back.
  check(backupLevel(manifest) <= CURRENT_MIGRATION, "BACKUP_SCHEMA_NEWER");
  check(manifest.dataByteLength === bundle.dataBytes.byteLength && manifest.dataSha256 === await sha256(bundle.dataBytes), "BACKUP_INTEGRITY_FAILED");
  const data = JSON.parse(decoder.decode(bundle.dataBytes)) as Data;
  check(data?.tables && typeof data.tables === "object", "BACKUP_TABLE_INVALID");
  const v1 = manifest.formatVersion === 1, current = !v1 && manifest.schemaMigration === CURRENT_MIGRATION;
  // v1: the exact tables and columns its fingerprint had. v2 at this code's migration: exactly ours.
  // v2 from an earlier migration: what it had, checked against the target after the upgrade steps.
  const expectedTables = v1 ? v1Tables(manifest.schemaSha256) : current ? BACKUP_TABLES : Object.keys(data.tables).sort();
  check(same(Object.keys(data.tables).sort(), [...expectedTables].sort()), "BACKUP_TABLE_COVERAGE_MISMATCH");
  check(manifest.recordCounts && same(Object.keys(manifest.recordCounts).sort(), [...expectedTables].sort()), "BACKUP_COUNTS_INVALID");
  let count = 0;
  for (const table of expectedTables) {
    check(/^[a-z][a-z0-9_]*$/.test(table), "BACKUP_TABLE_INVALID");
    const value = data.tables[table];
    if (v1) check(same(value?.columns, v1Columns(table, manifest.schemaSha256)), "BACKUP_COLUMNS_MISMATCH");
    else if (current) check(same(value?.columns, BACKUP_COLUMNS[table]), "BACKUP_COLUMNS_MISMATCH");
    check(value && Array.isArray(value.columns) && value.columns.length > 0 && Array.isArray(value.rows), "BACKUP_TABLE_INVALID");
    check(value.columns.every(column => typeof column === "string" && /^[a-z][a-z0-9_]*$/.test(column))
      && new Set(value.columns).size === value.columns.length, "BACKUP_COLUMNS_INVALID");
    check(manifest.recordCounts[table] === value.rows.length, "BACKUP_COUNTS_INVALID");
    count += value.rows.length;
    check(count <= MAX_ROWS, "BACKUP_CAPACITY_EXCEEDED");
    const offset = count - value.rows.length;
    for (let i = Math.max(0, start - offset); i < Math.min(value.rows.length, end - offset); i++) {
      const row = value.rows[i];
      check(Array.isArray(row) && row.length === value.columns.length, "BACKUP_ROW_INVALID");
      check(row.every(validCell), "BACKUP_UNSUPPORTED_CELL");
    }
  }
  check(count === manifest.totalRecordCount, "BACKUP_COUNTS_INVALID");
  return { manifest, data };
}
export async function uploadBackup(provider: BackupStorageProvider, id: string, bundle: PortableBackup): Promise<void> {
  const prefix = `cyweb/${id}/`;
  await provider.putObject(prefix + "data.json", bundle.dataBytes.slice());
  // Manifest last: an interrupted upload is not a complete pair.
  await provider.putObject(prefix + "manifest.json", bundle.manifestBytes.slice());
}
export async function storeVerifiedCopy(provider: BackupStorageProvider, bundle: PortableBackup, workspaceScope: string): Promise<void> {
  const { manifest } = await verifyPortableBackup(bundle, workspaceScope);
  const prefix = `cyweb/${manifest.backupId}/`;
  await uploadBackup(provider, manifest.backupId, bundle);
  const dataBytes = await provider.getObject(prefix + "data.json"), manifestBytes = await provider.getObject(prefix + "manifest.json");
  check(dataBytes && manifestBytes, "BACKUP_READBACK_MISSING");
  check(sameBytes(manifestBytes, bundle.manifestBytes) && sameBytes(dataBytes, bundle.dataBytes), "BACKUP_COPY_BYTES_CHANGED");
  await verifyPortableBackup({ manifestBytes, dataBytes }, workspaceScope);
}
// Internal fresh-database recovery primitive. Caller owns authorization, target isolation
// and confirmation. Production access is through the guarded backup rehearsal route.
/** Read-only preflight for the management UI; fail closed for missing/old schema
 * or any historical restored data. This never performs restore operations. */
export async function isEmptyRecoveryTarget(db: D1Database): Promise<boolean> {
  try {
    await layout(db);
    const row = await db.prepare(`SELECT CASE WHEN ${emptyTargetGuard()} THEN 1 ELSE 0 END AS empty_target`)
      .first<{ empty_target: number }>();
    return row?.empty_target === 1;
  } catch { return false; }
}
export async function validateEmptyBackupTarget(db: D1Database, bundle: PortableBackup, workspaceScope: string): Promise<{ manifest: Manifest; data: Data }> {
  const { manifest, data } = await verifyPortableBackup(bundle, workspaceScope);
  // The target must be exactly this code's schema (every table, every column).
  const target = await layout(db);
  const level = backupLevel(manifest);
  if (manifest.formatVersion === 1) upgradeV1(manifest.schemaSha256, data);
  for (const step of UPGRADES) if (step.migration > level) step.apply(data);
  // Map by name: a table the backup lacks restores empty; a column it lacks takes the database default.
  // Anything the target does not have is refused, never dropped silently.
  const tables = Object.keys(data.tables);
  check(tables.every(table => BACKUP_TABLES.includes(table)), "BACKUP_TABLE_COVERAGE_MISMATCH");
  for (const table of tables) check(data.tables[table].columns.every(column => target.columns[table].includes(column)), "BACKUP_COLUMNS_MISMATCH");
  if (level === CURRENT_MIGRATION) for (const table of BACKUP_TABLES) check(same(data.tables[table]?.columns, target.columns[table]), "BACKUP_COLUMNS_MISMATCH");
  const guard = emptyTargetGuard();
  const empty = await db.prepare(`SELECT CASE WHEN ${guard} THEN 1 ELSE 0 END AS empty_target`).first<{ empty_target: number }>();
  check(empty?.empty_target === 1, "BACKUP_TARGET_NOT_EMPTY");
  return { manifest, data };
}
/** Rows as a sorted list of JSON strings, over the given columns only. */
function projected(value: TableData, columns: string[]): string[] {
  const index = columns.map(column => value.columns.indexOf(column));
  check(index.every(i => i >= 0), "BACKUP_RECONCILIATION_FAILED");
  return value.rows.map(row => JSON.stringify(index.map(i => row[i]))).sort();
}
export async function restoreIntoEmptyDatabase(db: D1Database, bundle: PortableBackup, workspaceScope: string): Promise<void> {
  const { manifest, data } = await validateEmptyBackupTarget(db, bundle, workspaceScope);
  // Recheck emptiness inside the same transaction as all inserts to close the race.
  // Malformed JSON makes a failed guard abort the entire batch without deleting data.
  const emptyGuard = emptyTargetGuard();
  const statements = [db.prepare(`SELECT CASE WHEN ${emptyGuard} THEN 1 ELSE json('') END AS empty_target`),
    db.prepare("PRAGMA defer_foreign_keys = ON")];
  for(const table of ["hr_leave_types","hr_shift_types","hr_job_titles","hr_stores","regions","customer_statuses"])
    statements.push(db.prepare(`DELETE FROM ${identifier(table)}`));
  // 0061 seeds six online platforms. Replace those seeds only when a backup actually
  // carries the table; older snapshots retain the migration's default platforms.
  if(data.tables.item_web_platforms?.rows.length)
    statements.push(db.prepare("DELETE FROM item_web_platforms"));
  // 0101 seeds the confirmed 品名標籤; a backup that carries the table replaces them, an older one keeps them.
  if(data.tables.item_name_tags?.rows.length)
    statements.push(db.prepare("DELETE FROM item_name_tags"));
  // 0108 seeds the pending 性平法 schedule with no date; a backup that carries the table replaces it, an older one keeps it.
  if(data.tables.hr_legal_schedules?.rows.length)
    statements.push(db.prepare("DELETE FROM hr_legal_schedules"));
  for (const table of BACKUP_TABLES) {
    const value = data.tables[table];
    if (!value?.rows.length) continue;
    // Only the backup's own columns: the database fills any newer column with its default.
    // json_extract keeps each cell's JSON type (text, integer, real, null); json_each keeps row order.
    const insert = db.prepare(`INSERT INTO ${identifier(table)} (${value.columns.map(identifier).join(",")})
      SELECT ${value.columns.map((_, i) => `json_extract(value,'$[${i}]')`).join(",")} FROM json_each(?)`);
    let chunk: string[] = [], size = 0;
    const flush = () => { if (chunk.length) statements.push(insert.bind("[" + chunk.join(",") + "]")); chunk = []; size = 0; };
    for (const row of value.rows) {
      const json = JSON.stringify(row), bytes = encoder.encode(json).byteLength;
      if (size + bytes > RESTORE_CHUNK_BYTES) flush();
      chunk.push(json); size += bytes + 1;
    }
    flush();
  }
  await db.batch(statements);
  // Read everything back: each table the backup had must hold exactly its rows over its columns.
  const restored = JSON.parse(decoder.decode((await exportPortableBackup(db, { workspaceScope, appVersion: manifest.appVersion })).dataBytes)) as Data;
  for (const table of BACKUP_TABLES) {
    const value = data.tables[table];
    if (!value) continue;
    check(same(projected(restored.tables[table], value.columns), projected(value, value.columns)), "BACKUP_RECONCILIATION_FAILED");
  }
}
