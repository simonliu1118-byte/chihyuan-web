import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

// 0091 splits 交貨 into 收回驗收 + 入庫單. Seed the old shape, migrate, and prove the numbers did not move.
const files = readdirSync(new URL("../migrations/", import.meta.url)).filter(f => f.endsWith(".sql")).sort();
const run = (sql, list) => { for (const f of list) sql.exec(readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8")); };
const at = "2026-11-30T00:00:00.000Z";

export function seedOld(sql) {
  sql.exec("PRAGMA foreign_keys=ON");
  sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(1,'syn','9999','合成',1,?,?)").run(at, at);
  for (const [id, name] of [[1, "甲廠"], [2, "乙廠"]]) sql.prepare("INSERT INTO contractors(id,entity_type,display_name,created_at,updated_at) VALUES(?,'organization',?,?,?)").run(id, name, at, at);
  for (const [id, no, name] of [[1, "F1", "成品一"], [2, "M1", "料件"], [3, "F2", "成品二"], [4, "M2", "料件二"]])
    sql.prepare("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES(?,?,?,'個',?,?)").run(id, no, name, at, at);
  const order = sql.prepare("INSERT INTO outsourcing_orders(id,outsourcing_ref,contractor_id,contractor_name_snapshot,order_date,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?,1,?,1)");
  order.run(1, "OUT-1", 1, "甲廠", "2026-11-01", at, at); order.run(2, "OUT-2", 2, "乙廠", "2026-11-02", at, at);
  const product = sql.prepare("INSERT INTO outsourcing_order_products(id,outsourcing_order_id,item_id,planned_quantity,unit,sort_order) VALUES(?,?,?,?,'個',?)");
  product.run(1, 1, 1, 1000000, 0); product.run(2, 2, 1, 500000, 0); product.run(3, 2, 3, 300000, 1);
  sql.prepare("INSERT INTO outsourcing_issues(id,outsourcing_order_id,issued_date,created_at,created_by) VALUES(1,1,'2026-11-02',?,1),(2,2,'2026-11-03',?,1)").run(at, at);
  const move = sql.prepare("INSERT INTO contractor_stock_movements(id,contractor_id,item_id,movement_type,quantity_delta,occurred_at,issue_id,receipt_id,reversal_of_movement_id,created_at,operator_employee_id) VALUES(?,?,?,?,?,?,?,?,?,?,1)");
  move.run(1, 1, 2, "issue", 10000000, "2026-11-02", 1, null, null, at);
  move.run(2, 2, 2, "issue", 5000000, "2026-11-03", 2, null, null, at);
  const receipt = sql.prepare("INSERT INTO outsourcing_receipts(id,outsourcing_order_id,received_date,erp_no,note,cancelled_at,created_at,created_by) VALUES(?,?,?,?,?,?,?,1)");
  const item = sql.prepare("INSERT INTO outsourcing_receipt_items(id,receipt_id,order_product_id,item_id,bom_recipe_id,quantity,unit,pricing_unit,unit_price,sort_order) VALUES(?,?,?,?,NULL,?,'個',?,?,?)");
  // order 1: three active partial deliveries (two on the same day) and one cancelled delivery with its reversal.
  receipt.run(1, 1, "2026-11-05", "E1", "第一批", null, at); item.run(1, 1, 1, 1, 300000, "個", 12000, 0);
  receipt.run(2, 1, "2026-11-05", null, null, null, at); item.run(2, 2, 1, 1, 200000, "個", 12000, 0);
  receipt.run(3, 1, "2026-11-10", "E3", null, "2026-11-11T00:00:00Z", at); item.run(3, 3, 1, 1, 100000, "個", 12000, 0);
  receipt.run(4, 1, "2026-11-20", "E4", null, null, at); item.run(4, 4, 1, 1, 250000, "個", 15000, 0);
  // order 2: one delivery with two products.
  receipt.run(5, 2, "2026-11-05", "E5", "乙廠", null, at); item.run(5, 5, 2, 1, 400000, "個", 11000, 0); item.run(6, 5, 3, 3, 100000, "個", 20000, 1);
  move.run(3, 1, 2, "consumption", -300000, "2026-11-05", null, 1, null, at);
  move.run(4, 1, 2, "consumption", -200000, "2026-11-05", null, 2, null, at);
  move.run(5, 1, 2, "consumption", -100000, "2026-11-10", null, 3, null, at);
  move.run(6, 1, 2, "reversal", 100000, "2026-11-11", null, 3, 5, at);
  move.run(7, 1, 2, "consumption", -250000, "2026-11-20", null, 4, null, at);
  move.run(8, 2, 2, "consumption", -400000, "2026-11-05", null, 5, null, at);
  move.run(9, 2, 4, "consumption", -100000, "2026-11-05", null, 5, null, at);
  // statements: a draft with deliveries 1+2, a confirmed one (partly paid) with delivery 4 and a manual adjustment, a confirmed one for 乙廠.
  const statement = sql.prepare("INSERT INTO outsourcing_statements(id,contractor_id,statement_date,period_month,status_code,confirmed_at,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,1,?,1)");
  statement.run(1, 1, "2026-11-25", "2026-11", "draft", null, at, at);
  statement.run(2, 1, "2026-11-26", null, "confirmed", at, at, at);
  statement.run(3, 2, "2026-11-26", null, "confirmed", at, at, at);
  const line = sql.prepare("INSERT INTO outsourcing_statement_lines(id,statement_id,receipt_item_id,pricing_unit,quantity,unit_price,amount) VALUES(?,?,?,'個',?,?,?)");
  line.run(1, 1, 1, 300000, 12000, 360000); line.run(2, 1, 2, 200000, 12000, 240000); line.run(3, 2, 4, 250000, 15000, 375000);
  line.run(4, 3, 5, 400000, 11000, 440000); line.run(5, 3, 6, 100000, 20000, 200000);
  sql.prepare("INSERT INTO outsourcing_statement_adjustments(id,statement_id,description,amount,sort_order) VALUES(1,2,'運費',-5000,0),(2,1,'折讓',-1000,0)").run();
  sql.prepare("INSERT INTO outsourcing_statement_payments(id,statement_id,payment_date,method,amount,created_at,created_by) VALUES(1,2,'2026-11-28','cash',100000,?,1)").run(at);
}

const plain = rows => rows.map(r => ({ ...r }));
const statementTotals = sql => plain(sql.prepare(`SELECT s.id,COALESCE((SELECT SUM(amount) FROM outsourcing_statement_lines WHERE statement_id=s.id),0)+COALESCE((SELECT SUM(amount) FROM outsourcing_statement_adjustments WHERE statement_id=s.id),0) total,
    s.status_code,(SELECT COALESCE(SUM(amount),0) FROM outsourcing_statement_payments WHERE statement_id=s.id) paid FROM outsourcing_statements s ORDER BY s.id`).all());
const stockBalances = sql => plain(sql.prepare("SELECT contractor_id,item_id,SUM(quantity_delta) n FROM contractor_stock_movements GROUP BY contractor_id,item_id ORDER BY 1,2").all());
const lineAmounts = sql => plain(sql.prepare("SELECT id,statement_id,pricing_unit,quantity,unit_price,amount FROM outsourcing_statement_lines ORDER BY id").all());
const deliveredOld = sql => plain(sql.prepare(`SELECT p.id product,COALESCE(SUM(CASE WHEN r.cancelled_at IS NULL THEN ri.quantity END),0) n FROM outsourcing_order_products p
    LEFT JOIN outsourcing_receipt_items ri ON ri.order_product_id=p.id LEFT JOIN outsourcing_receipts r ON r.id=ri.receipt_id GROUP BY p.id ORDER BY p.id`).all());
const deliveredNew = sql => plain(sql.prepare(`SELECT p.id product,COALESCE(SUM(CASE WHEN s.cancelled_at IS NULL THEN si.passed_qty+si.deducted_qty END),0) n FROM outsourcing_order_products p
    LEFT JOIN outsourcing_stock_in_items si ON si.order_product_id=p.id LEFT JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id GROUP BY p.id ORDER BY p.id`).all());

test("0091 keeps delivered quantity, contractor stock balance and statement totals exactly", () => {
  assert.ok(files.includes("0091_outsourcing_flow_v2.sql"));
  const sql = new DatabaseSync(":memory:");
  run(sql, files.filter(f => f < "0091"));
  seedOld(sql);
  const before = { delivered: deliveredOld(sql), stock: stockBalances(sql), statements: statementTotals(sql), lines: lineAmounts(sql) };
  assert.deepEqual(before.delivered.map(r => r.n), [750000, 400000, 100000]);
  run(sql, files.filter(f => f >= "0091"));
  assert.deepEqual({ delivered: deliveredNew(sql), stock: stockBalances(sql), statements: statementTotals(sql), lines: lineAmounts(sql) }, before);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(), []);

  // every receipt became an inspection with counted = passed = quantity, no rework or deduction
  const insp = plain(sql.prepare("SELECT i.id,i.cancelled_at,i.source_receipt_id,ii.counted_qty,ii.passed_qty,ii.rework_qty,ii.deducted_qty,ii.rework_returned_qty,ii.deduction_mode FROM outsourcing_inspections i JOIN outsourcing_inspection_items ii ON ii.inspection_id=i.id ORDER BY ii.id").all());
  assert.equal(insp.length, 6);
  for (const r of insp) {
    assert.equal(r.source_receipt_id, r.id); assert.equal(r.counted_qty, r.passed_qty);
    assert.equal(r.rework_qty + r.deducted_qty + r.rework_returned_qty, 0); assert.equal(r.deduction_mode, null);
  }
  assert.deepEqual(insp.filter(r => r.cancelled_at).map(r => r.id), [3]);

  // active receipts -> stock-ins (same date / ERP no, numbered per date); the cancelled one has none
  const stockIns = plain(sql.prepare("SELECT id,stock_in_ref,stock_in_date,erp_no,note,cancelled_at FROM outsourcing_stock_ins ORDER BY id").all());
  assert.deepEqual(stockIns.map(r => r.id), [1, 2, 4, 5]);
  assert.deepEqual(stockIns.map(r => r.stock_in_ref), ["MI20261105001", "MI20261105002", "MI20261120001", "MI20261105003"]);
  assert.deepEqual(stockIns.map(r => r.erp_no), ["E1", null, "E4", "E5"]);
  assert.equal(stockIns.every(r => r.cancelled_at === null), true);
  const sii = plain(sql.prepare("SELECT si.id,si.stock_in_id,si.inspection_item_id,si.order_product_id,si.passed_qty,si.deducted_qty,si.unit_price,si.deduction_amount,ii.counted_qty FROM outsourcing_stock_in_items si JOIN outsourcing_inspection_items ii ON ii.id=si.inspection_item_id ORDER BY si.id").all());
  assert.deepEqual(sii.map(r => r.id), [1, 2, 4, 5, 6]);
  for (const r of sii) { assert.equal(r.passed_qty, r.counted_qty); assert.equal(r.deducted_qty, 0); assert.equal(r.deduction_amount, 0); }
  assert.deepEqual(sii.map(r => r.unit_price), [12000, 12000, 15000, 11000, 20000]);

  // consumption of active deliveries now hangs on the stock-in; the cancelled delivery's rows keep pointing at the old receipt
  const moves = plain(sql.prepare("SELECT id,receipt_id,stock_in_id FROM contractor_stock_movements WHERE movement_type<>'issue' ORDER BY id").all());
  assert.deepEqual(moves.map(r => [r.id, r.receipt_id, r.stock_in_id]), [[3, null, 1], [4, null, 2], [5, 3, null], [6, 3, null], [7, null, 4], [8, null, 5], [9, null, 5]]);

  // statement lines point at the matching stock-in item, ids / amounts untouched, the manual adjustment is not an automatic deduction
  assert.deepEqual(sql.prepare("SELECT id,stock_in_item_id FROM outsourcing_statement_lines ORDER BY id").all().map(r => [r.id, r.stock_in_item_id]), [[1, 1], [2, 2], [3, 4], [4, 5], [5, 6]]);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM outsourcing_statement_adjustments WHERE source_stock_in_item_id IS NOT NULL").get().n, 0);
  // a stock-in item can be on one statement only
  assert.throws(() => sql.prepare("INSERT INTO outsourcing_statement_lines(statement_id,stock_in_item_id,pricing_unit,quantity) VALUES(1,1,'個',1)").run());
  // old tables are kept as history
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM outsourcing_receipts").get().n, 5);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM outsourcing_receipt_items").get().n, 6);
});

test("0091 constraints: inspection sums, deduction mode and unique references", () => {
  const sql = new DatabaseSync(":memory:");
  run(sql, files.filter(f => f < "0091")); seedOld(sql); run(sql, files.filter(f => f >= "0091"));
  const ins = sql.prepare("INSERT INTO outsourcing_inspection_items(inspection_id,order_product_id,item_id,unit,counted_qty,passed_qty,rework_qty,deducted_qty,rework_returned_qty,deduction_mode,deduction_value) VALUES(1,1,1,'個',?,?,?,?,?,?,?)");
  ins.run(100, 80, 10, 10, 0, "per_unit", 500);
  assert.throws(() => ins.run(100, 80, 10, 5, 0, null, null), /CHECK/);
  assert.throws(() => ins.run(100, 100, 0, 0, 0, "lump", 100), /CHECK/);
  assert.throws(() => ins.run(100, 90, 0, 10, 0, "percent", 101), /CHECK/);
  assert.throws(() => ins.run(100, 100, 0, 0, 101, null, null), /CHECK/);
  assert.throws(() => ins.run(100, 90, 0, 10, 0, "weird", 1), /CHECK/);
  assert.throws(() => sql.prepare("INSERT INTO outsourcing_stock_ins(stock_in_ref,outsourcing_order_id,stock_in_date,created_at,created_by) VALUES('MI20261105001',1,'2026-11-05',?,1)").run(at));
});

test("a portable backup taken before 0091 restores into the new tables with the same rows the migration produces", async () => {
  const {build} = await import("esbuild");
  const {createHash} = await import("node:crypto");
  const compiled = await build({entryPoints: ["scripts/test-support/portable-backup.ts"], bundle: true, write: false, platform: "node", format: "esm"});
  const {exportPortableBackup, verifyPortableBackup, restoreIntoEmptyDatabase} = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64"));
  const wrap = sql => ({prepare(query) { const st = sql.prepare(query); let params = []; const execute = () => ({results: st.all(...params), meta: {}});
    return {bind(...p) { params = p; return this; }, execute, async first() { return execute().results[0] ?? null; }, async all() { return execute(); }, async run() { return execute(); }}; },
    async batch(stmts) { sql.exec("BEGIN"); try { const out = stmts.map(s => s.execute()); sql.exec("COMMIT"); return out; } catch (e) { sql.exec("ROLLBACK"); throw e; } }});
  const source = new DatabaseSync(":memory:");
  run(source, files.filter(f => f < "0091")); seedOld(source); run(source, files.filter(f => f >= "0091"));
  const bundle = await exportPortableBackup(wrap(source), {workspaceScope: "synthetic", appVersion: "0.31.5"});
  // Rewrite it as a 0090 backup: no new-table rows, old column names, consumption still on the receipt.
  const manifest = JSON.parse(Buffer.from(bundle.manifestBytes)), data = JSON.parse(Buffer.from(bundle.dataBytes));
  const col = (table, name) => data.tables[table].columns.indexOf(name);
  const drop = (table, column) => { const i = col(table, column); data.tables[table].columns.splice(i, 1); data.tables[table].rows.forEach(r => r.splice(i, 1)); };
  const movement = data.tables.contractor_stock_movements, rec = col("contractor_stock_movements", "receipt_id"), stock = col("contractor_stock_movements", "stock_in_id");
  for (const row of movement.rows) if (row[stock] !== null) { row[rec] = row[stock]; }
  drop("contractor_stock_movements", "stock_in_id"); drop("outsourcing_statement_adjustments", "source_stock_in_item_id");
  data.tables.outsourcing_statement_lines.columns[col("outsourcing_statement_lines", "stock_in_item_id")] = "receipt_item_id";
  for (const t of ["outsourcing_inspections", "outsourcing_inspection_items", "outsourcing_stock_ins", "outsourcing_stock_in_items"]) delete data.tables[t];
  manifest.schemaMigration = "0090_erp_sales_unit";
  manifest.recordCounts = Object.fromEntries(Object.entries(data.tables).map(([t, d]) => [t, d.rows.length]));
  manifest.totalRecordCount = Object.values(data.tables).reduce((n, d) => n + d.rows.length, 0);
  const dataBytes = Buffer.from(JSON.stringify(data)); manifest.dataSha256 = createHash("sha256").update(dataBytes).digest("hex"); manifest.dataByteLength = dataBytes.length;
  const old = {manifestBytes: Buffer.from(JSON.stringify(manifest)), dataBytes};
  const target = new DatabaseSync(":memory:"); target.exec("PRAGMA foreign_keys=ON"); run(target, files);
  await verifyPortableBackup(old, "synthetic"); await restoreIntoEmptyDatabase(wrap(target), old, "synthetic");
  for (const t of ["outsourcing_inspections", "outsourcing_inspection_items", "outsourcing_stock_ins", "outsourcing_stock_in_items", "outsourcing_statement_lines", "contractor_stock_movements", "outsourcing_statement_adjustments"])
    assert.deepEqual(plain(target.prepare(`SELECT * FROM ${t} ORDER BY id`).all()), plain(source.prepare(`SELECT * FROM ${t} ORDER BY id`).all()), t);
  assert.deepEqual({delivered: deliveredNew(target), stock: stockBalances(target), statements: statementTotals(target)}, {delivered: deliveredNew(source), stock: stockBalances(source), statements: statementTotals(source)});
});
