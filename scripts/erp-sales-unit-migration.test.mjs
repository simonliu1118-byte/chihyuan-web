import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

// 0090 rebuilds erp_sales_daily／erp_sales_items with 單位 in the key and keeps every existing row.
const files = readdirSync(new URL("../migrations/", import.meta.url)).filter(f => f.endsWith(".sql")).sort();
const run = (sql, list) => { for (const f of list) sql.exec(readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8")); };

test("0090 keeps existing sales history, taking each 品號's stored unit ('' when none)", () => {
  assert.ok(files.includes("0090_erp_sales_unit.sql"));
  const sql = new DatabaseSync(":memory:");
  run(sql, files.filter(f => f < "0090"));
  const at = "2026-10-21T00:00:00Z";
  sql.prepare("INSERT INTO erp_sales_items(item_code,item_name,unit,stock,stock_at,updated_at) VALUES(?,?,?,?,?,?)").run("X1", "假品名", "盒", 7, at, at);
  sql.prepare("INSERT INTO erp_sales_items(item_code,item_name,unit,updated_at) VALUES(?,?,?,?)").run("X2", "無單位", "", at);
  const day = sql.prepare("INSERT INTO erp_sales_daily(item_code,sale_date,sold,returned,sold_gift,returned_gift,updated_at,query_id) VALUES(?,?,?,?,?,?,?,?)");
  day.run("X1", "2026-10-01", 5, 1, 2, 0, at, "q1");
  day.run("X2", "2026-10-02", 3, 0, 0, 0, at, "q1");
  day.run("X3", "2026-10-03", 1, 0, 0, 0, at, "q2"); // no item row: unit ''
  run(sql, files.filter(f => f >= "0090"));
  assert.deepEqual(sql.prepare("SELECT item_code,unit,sale_date,sold,returned,sold_gift,query_id FROM erp_sales_daily ORDER BY item_code").all().map(r => ({ ...r })), [
    { item_code: "X1", unit: "盒", sale_date: "2026-10-01", sold: 5, returned: 1, sold_gift: 2, query_id: "q1" },
    { item_code: "X2", unit: "", sale_date: "2026-10-02", sold: 3, returned: 0, sold_gift: 0, query_id: "q1" },
    { item_code: "X3", unit: "", sale_date: "2026-10-03", sold: 1, returned: 0, sold_gift: 0, query_id: "q2" },
  ]);
  assert.deepEqual(sql.prepare("SELECT item_code,unit,item_name,stock,stock_at,updated_at FROM erp_sales_items ORDER BY item_code").all().map(r => ({ ...r })), [
    { item_code: "X1", unit: "盒", item_name: "假品名", stock: 7, stock_at: at, updated_at: at },
    { item_code: "X2", unit: "", item_name: "無單位", stock: null, stock_at: null, updated_at: at },
  ]);
  // The key now includes the unit: the same 品號 and day may exist once per unit, not twice per unit.
  sql.prepare("INSERT INTO erp_sales_daily(item_code,unit,sale_date,updated_at,query_id) VALUES('X1','箱','2026-10-01',?,'q3')").run(at);
  assert.throws(() => sql.prepare("INSERT INTO erp_sales_daily(item_code,unit,sale_date,updated_at,query_id) VALUES('X1','箱','2026-10-01',?,'q4')").run(at));
});
