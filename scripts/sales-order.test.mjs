// 銷售工單（V0.36.0）：打單 → 填單號 → 讀回核對 → 核價 → 列印 → 撿貨 → 出貨，用隔離的 SQLite 跑真正的後端。全部是假資料。
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";
import { erpOrder, salesOrderSeed } from "./test-support/sales-order-fixture.mjs";

let api, folder;
before(async () => {
  folder = await mkdtemp(join(process.cwd(), ".tmp-sales-"));
  await build({ stdin: { contents: `export { handleSalesOrderRoute } from "./worker/http/sales-order-routes";
    export { handleHomeHubRoute } from "./worker/http/home-hub-routes";
    export { settleErpRead, clearFinishedContent } from "./worker/sales-order/erp-read";
    export * from "./shared/sales-work-order";`, resolveDir: resolve("."), loader: "ts" },
    outfile: join(folder, "sales.mjs"), bundle: true, platform: "node", format: "esm", external: ["cloudflare:workers"] });
  api = await import(pathToFileURL(join(folder, "sales.mjs")).href);
});
after(() => rm(folder, { recursive: true, force: true }));

function setup(...modules) {
  const f = botCenterFixture("USER"), seed = salesOrderSeed(f.sql), cookie = "cyweb_identity_session=cyid_" + "a".repeat(64);
  const grant = (...codes) => { for (const code of codes) f.sql.prepare("INSERT OR REPLACE INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(1,?,1,'2026-12-01')").run(code); };
  grant(...modules);
  const send = async (path, method = "GET", json) => {
    const response = await api.handleSalesOrderRoute(new Request("https://x.test/api/business/orders" + path, { method, headers: { cookie, "content-type": "application/json" }, body: json && JSON.stringify(json) }), f.env, "r1");
    const body = await response.json();
    return { status: response.status, data: body.data, error: body.error };
  };
  const ok = async (...args) => { const reply = await send(...args); assert.ok(reply.status < 300, JSON.stringify(reply.error)); return reply.data; };
  const act = (order, action, extra = {}) => send(`/${order.id}/actions`, "POST", { action, revision: order.revision, ...extra });
  const did = async (...args) => { const reply = await act(...args); assert.equal(reply.status, 200, JSON.stringify(reply.error)); return reply.data; };
  /** 公司電腦讀完這張單據。 */
  const settle = async (order, outcome) => {
    const query = f.sql.prepare("SELECT erp_query_id id FROM sales_work_orders WHERE id=?").get(order.id).id;
    assert.ok(query, "正在等 ERP");
    f.sql.prepare("UPDATE erp_item_queries SET status='DONE' WHERE id=?").run(query);
    await f.env.DB.batch(await api.settleErpRead(f.env.DB, query, { status: "DONE", order: null, error: null, ...outcome }, new Date().toISOString()));
    return ok("/" + order.id);
  };
  let n = 0;
  const body = (extra = {}) => ({ customerId: 1, documentDate: null, invoiceKind: "GENERAL", hidePrice: false, note: "下午送", requestKey: "request-" + String(++n).padStart(4, "0"),
    lines: [{ itemNo: "A001", quantity: 2, gift: 1, unit: "盒", price: null }, { itemNo: "A002", quantity: 3, gift: 0, unit: "箱", price: 90 }], ...extra });
  return { ...f, seed, grant, send, ok, act, did, settle, body, rows: sql => f.sql.prepare(sql).all().map(row => ({ ...row })) };
}
const NO = "230X-20261230001";

test("整個流程：送出、填單號、讀回、確認價格、列印、撿貨、出貨", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING");
  let order = await f.ok("", "POST", f.body());
  assert.equal(order.status, "waiting"); assert.equal(order.ownerName, "合成同事"); assert.equal(order.priceTax, "未稅");
  assert.deepEqual(order.lines.map(line => [line.name, line.stock, line.short]), [["示範品甲", 10, false], ["示範品乙", 2, true]]); assert.equal(order.stockShort, true);
  order = await f.did(order, "erpNo", { erpNo: NO });
  assert.equal(order.reading, true); assert.deepEqual(order.actions, [], "讀取中不能操作");
  assert.deepEqual(f.rows("SELECT query_type,target_code,item_no FROM erp_item_queries"), [{ query_type: "ORDER", target_code: NO, item_no: "ORDER" }]);
  order = await f.settle(order, { order: erpOrder(NO) });
  assert.equal(order.status, "pricing"); assert.equal(order.total, "3,150"); assert.equal(order.erpDate, "2026/12/30");
  assert.deepEqual(api.typedPrices(order.lines, order.erp), [null, 90], "ERP 單價和特殊單價不同才標出來");
  for (const [action, status] of [["confirm", "printing"], ["printed", "picking"], ["ready", "ready"], ["shipped", "shipped"]]) { order = await f.did(order, action); assert.equal(order.status, status); }
  assert.ok(order.finishedAt); assert.deepEqual(order.stages.map(stage => stage.s), ["waiting", "pricing", "printing", "picking", "ready", "shipped"]);
  assert.deepEqual(f.rows("SELECT action FROM audit_events WHERE entity_type='sales_work_order' ORDER BY id").map(row => row.action.split(".")[1]), ["created", "erp_no", "confirm", "printed", "ready", "shipped"]);
  const audit = JSON.stringify(f.rows("SELECT * FROM audit_events WHERE entity_type='sales_work_order'"));
  for (const word of ["示範品", "下午送", "3,150", "A001"]) assert.ok(!audit.includes(word), "異動紀錄不記明細與價格：" + word);
});

test("改價：ERP 改成要求的單價才自動進待列印", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING");
  let order = await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: NO });
  order = await f.settle(order, { order: erpOrder(NO) });
  assert.equal((await f.act(order, "requestPrice", { prices: [{ line: 1, price: 100 }] })).status, 422, "和現在一樣不算改價");
  order = await f.did(order, "requestPrice", { prices: [{ line: 1, price: 90 }] });
  assert.deepEqual(order.priceRequests, [{ line: 1, itemCode: "A002", from: 100, to: 90 }]);
  order = await f.settle(await f.did(order, "reread"), { order: erpOrder(NO) });
  assert.equal(order.status, "price_fix"); assert.equal(order.problemCode, "PRICE");
  order = await f.settle(await f.did(order, "reread"), { order: erpOrder(NO, { prices: ["1,425", "90"], total: "3,120" }) });
  assert.equal(order.status, "printing"); assert.equal(order.total, "3,120"); assert.deepEqual(order.priceRequests, []);
});

test("讀回和工單不同、查不到、客戶不同都進待處理", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING");
  let order = await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: NO });
  order = await f.settle(order, { status: "NOT_FOUND" });
  assert.equal(order.problemCode, "NOT_FOUND"); assert.equal(order.erpNo, null, "查不到的單號不留著占用");
  order = await f.settle(await f.did(order, "erpNo", { erpNo: NO }), { order: { ...erpOrder(NO), customerCode: "C999" } });
  assert.equal(order.problemCode, "CUSTOMER"); assert.equal(order.erpNo, null);
  const short = erpOrder(NO); short.lines[0].quantity = "1";
  order = await f.settle(await f.did(order, "erpNo", { erpNo: NO }), { order: short });
  assert.equal(order.problemCode, "LINES"); assert.match(order.problemText, /A001 示範品甲：工單 2 盒＋贈 1，ERP 1 盒＋贈 1/);
  order = await f.did(order, "acceptErp"); assert.equal(order.status, "pricing"); assert.equal(order.problemText, "");
  const failed = await f.settle(await f.did(order, "reread"), { status: "FAILED", error: "ERP 沒有開啟" });
  assert.equal(failed.status, "pricing", "重新讀取失敗不改變進度"); assert.match(failed.problemText, /ERP 沒有開啟/);
});

test("取消：進 ERP 前直接作廢；進 ERP 後等內勤作廢，可以反悔", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING");
  const early = await f.ok("", "POST", f.body());
  assert.equal((await f.act(early, "cancel")).status, 422, "要寫原因");
  assert.equal((await f.did(early, "cancel", { reason: "客戶取消" })).status, "voided");
  let order = await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: NO });
  const short = erpOrder(NO); short.lines[0].quantity = "1";
  order = await f.settle(order, { order: short });
  order = await f.did(order, "cancel", { reason: "客戶取消" }); assert.equal(order.status, "cancelling");
  order = await f.did(order, "undo"); assert.equal(order.status, "problem"); assert.equal(order.problemCode, "LINES", "反悔後原本的問題還在"); assert.equal(order.cancelReason, "");
  order = await f.did(await f.did(order, "cancel", { reason: "客戶取消" }), "voided"); assert.equal(order.status, "voided"); assert.deepEqual(order.actions, []);
  const next = await f.ok("", "POST", f.body());
  assert.equal((await f.act(next, "erpNo", { erpNo: NO })).status, 200, "作廢的單號可以再用");
});

test("同一次送出只建立一張；單號不能重複；舊畫面不能覆蓋", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING"), body = f.body();
  const first = await f.ok("", "POST", body), again = await f.ok("", "POST", body);
  assert.equal(first.id, again.id); assert.equal(f.rows("SELECT id FROM sales_work_orders").length, 1);
  await f.did(first, "erpNo", { erpNo: NO });
  const second = await f.ok("", "POST", f.body());
  assert.equal((await f.act(second, "erpNo", { erpNo: NO })).error.code, "ERP_NO_USED");
  assert.equal((await f.act(second, "erpNo", { erpNo: "220X-20261230001" })).status, 422, "只收銷貨單");
  const edited = await f.ok("/" + second.id, "PATCH", { ...f.body({ note: "改備註" }), revision: second.revision });
  assert.equal(edited.note, "改備註");
  assert.equal((await f.send("/" + second.id, "PATCH", { ...f.body(), revision: second.revision })).error.code, "VERSION_CONFLICT");
  assert.equal((await f.act(second, "cancel", { reason: "x" })).error.code, "VERSION_CONFLICT");
});

test("送出檢查：客戶代號、品號、單位、數量", async () => {
  const f = setup("ORDERS"), line = { itemNo: "A001", quantity: 1, gift: 0, unit: "盒", price: null };
  for (const extra of [{ customerId: 2 }, { customerId: 99 }, { lines: [] }, { lines: [{ ...line, itemNo: "Z9" }] }, { lines: [{ ...line, unit: "打" }] }, { lines: [{ ...line, quantity: 0 }] }, { lines: [{ ...line, price: -1 }] },
    { invoiceKind: "RECEIPT" }, { documentDate: "2026-13-01" }]) assert.equal((await f.send("", "POST", f.body(extra))).status, 422, JSON.stringify(extra));
  assert.equal((await f.ok("", "POST", f.body({ lines: [{ ...line, quantity: 0, gift: 5 }] }))).status, "waiting", "只有贈品也可以");
  assert.deepEqual((await f.ok("/item-info?itemNo=A002&itemNo=A001")).map(item => [item.itemNo, item.stock, item.units.map(unit => unit.text)]).sort(), [["A001", 10, ["盒"]], ["A002", 20, ["包", "箱（10包）"]]]);
});

test("權限：沒有銷售工單進不來；沒有出貨作業不能填單號、看出貨作業、改設定", async () => {
  const none = setup();
  assert.equal((await none.send("")).status, 403);
  const f = setup("ORDERS"), order = await f.ok("", "POST", f.body());
  assert.deepEqual(order.actions, ["edit", "cancel"]);
  assert.equal((await f.act(order, "erpNo", { erpNo: NO })).error.code, "ACCESS_DENIED");
  for (const [path, method, json] of [["/desk"], ["/settings"], ["/settings", "PUT", {}], ["/batch", "POST", { action: "printed", orders: [{ id: 1, revision: 1 }] }]]) assert.equal((await f.send(path, method, json)).status, 403, path);
  // 別人的工單：看得到，不能改也不能取消。
  f.sql.exec("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(2,'other','0002','別的業務',1,'2026','2026'); UPDATE sales_work_orders SET owner_member_id=2,created_by=2");
  assert.equal((await f.ok("?scope=mine")).rows.length, 0); assert.equal((await f.ok("?scope=all")).rows.length, 1);
  assert.deepEqual((await f.ok("/" + order.id)).actions, []);
  assert.equal((await f.act(order, "cancel", { reason: "x" })).error.code, "ACCESS_DENIED");
});

test("出貨作業一次勾選多張；剛被更新的略過並回報", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING"), made = [];
  for (let index = 1; index <= 3; index++) {
    const no = "230X-2026123000" + index;
    made.push(await f.did(await f.settle(await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: no }), { order: erpOrder(no) }), "confirm"));
  }
  assert.equal((await f.ok("/desk")).rows.length, 3);
  const result = await f.ok("/batch", "POST", { action: "printed", orders: made.map((order, index) => ({ id: order.id, revision: order.revision + (index === 2 ? 5 : 0) })) });
  assert.deepEqual(result, { done: 2, skipped: 1 });
  assert.deepEqual((await f.ok("/desk")).rows.map(row => row.status), ["picking", "picking", "printing"]);
  assert.equal(f.rows("SELECT id FROM audit_events WHERE action='sales_work_order.printed'").length, 2);
  assert.equal((await f.ok(`/${made[0].id}`)).actions.includes("undo"), true);
  const back = await f.did(await f.ok(`/${made[0].id}`), "undo"); assert.equal(back.status, "printing");
});

test("清單：未完成全部列出，狀態可複選，可搜品名、單號、客戶與期間", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING");
  const a = await f.ok("", "POST", f.body()), b = await f.ok("", "POST", f.body({ customerId: 3, lines: [{ itemNo: "A002", quantity: 1, gift: 0, unit: "包", price: null }] }));
  await f.did(b, "cancel", { reason: "x" });
  const ids = async query => (await f.ok(query)).rows.map(row => row.id);
  assert.deepEqual(await ids(""), [a.id, b.id]);
  assert.deepEqual(await ids("?status=waiting"), [a.id]); assert.deepEqual(await ids("?status=waiting&status=voided"), [a.id, b.id]);
  assert.deepEqual(await ids("?q=" + encodeURIComponent("示範品甲")), [a.id]); assert.deepEqual(await ids("?q=" + encodeURIComponent("乙中醫")), [b.id]);
  assert.deepEqual(await ids("?from=2020-01-01&to=2020-02-01"), []); assert.equal((await f.send("?status=bad")).status, 422);
  assert.equal((await f.ok("")).searchedFrom === null, false, "只往回找 90 天要講清楚");
});

test("完成 10 天後清掉原始內容，單號、客戶與各階段的人和時間留著", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING");
  let order = await f.settle(await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: NO }), { order: erpOrder(NO) });
  order = await f.did(await f.did(await f.did(order, "confirm"), "printed"), "sent");
  const done = Date.parse(order.finishedAt);
  await api.clearFinishedContent(f.env.DB, done + 9 * 86400000); assert.ok((await f.ok("/" + order.id)).lines);
  await api.clearFinishedContent(f.env.DB, done + 11 * 86400000);
  const left = await f.ok("/" + order.id);
  assert.equal(left.lines, null); assert.equal(left.erp, null); assert.equal(left.note, ""); assert.deepEqual(left.actions, []);
  assert.equal(left.erpNo, NO); assert.equal(left.customerNo, "C001"); assert.equal(left.stages.length, 5);
});

test("公司電腦沒連線：查看那張工單時就結束等待，放進待處理", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING"), order = await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: NO });
  f.sql.exec("UPDATE erp_item_queries SET created_at='2026-01-01T00:00:00.000Z',expires_at='2026-01-01T01:00:00.000Z'");
  const now = await f.ok("/" + order.id);
  assert.equal(now.reading, false); assert.equal(now.status, "problem"); assert.equal(now.problemCode, "READ_FAILED");
});

test("鈴鐺：業務看等自己確認價格的，內勤看待輸入與待處理", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING"), cookie = "cyweb_identity_session=cyid_" + "a".repeat(64);
  const waiting = await f.ok("", "POST", f.body()); await f.settle(await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: NO }), { order: erpOrder(NO) });
  const read = async () => (await (await api.handleHomeHubRoute(new Request("https://x.test/api/hub/reminders", { headers: { cookie } }), f.env, "r1")).json()).data.items.filter(item => item.kind === "salesOrder").map(item => [item.id, item.title]);
  assert.deepEqual(await read(), [["pricing", "銷售工單等你確認價格 1 張"], ["waiting", "銷售工單待輸入 ERP 1 張"]]);
  f.sql.exec("DELETE FROM app_member_module_access WHERE module_code='ORDERS_SHIPPING'");
  assert.deepEqual((await read()).map(row => row[0]), ["pricing"]); assert.ok(waiting.id);
});

test("設定：工作時間、超時天數、銷貨單別；填單號只打數字會接上單別", async () => {
  const f = setup("ORDERS", "ORDERS_SHIPPING"), old = await f.ok("/settings");
  assert.deepEqual(old.settings.overdueDays, { erp: 2, price: 2, print: 2, pick: 2, ship: 2 }); assert.equal(old.settings.documentKind, "", "實際單別不寫在程式裡");
  for (const bad of [{ workDays: [] }, { start: "18:00", end: "09:00" }, { overdueDays: { ...old.settings.overdueDays, erp: 0 } }, { documentKind: "11A" }]) assert.equal((await f.send("/settings", "PUT", { ...old.settings, revision: 0, ...bad })).status, 422);
  const saved = await f.ok("/settings", "PUT", { ...old.settings, documentKind: "230x", overdueDays: { ...old.settings.overdueDays, pick: 1.5 }, revision: 0 });
  assert.equal(saved.settings.documentKind, "230X"); assert.equal((await f.send("/settings", "PUT", { ...old.settings, revision: 0 })).status, 409);
  assert.equal((await f.did(await f.ok("", "POST", f.body()), "erpNo", { erpNo: "20261230001" })).erpNo, NO);
});

test("計時只算工作時間，扣掉週末與國定假日；完成後停止；超時只標時間", () => {
  const clock = { workDays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", overdueDays: { erp: 2, price: 2, print: 2, pick: 2, ship: 2 }, holidays: ["2027-01-01"] };
  const at = text => Date.parse(text + "+08:00"), iso = text => new Date(at(text)).toISOString();
  assert.equal(api.workMinutes(at("2026-12-31T17:00:00"), at("2027-01-04T10:00:00"), clock), 120, "跨年假與週末只算兩小時");
  assert.deepEqual([13, 65, 540, 540 * 2 + 185].map(value => api.formatWork(value, clock)), ["13分", "1時05分", "1天", "2天3時"]);
  const stages = [["waiting", "2026-12-28T09:00:00"], ["pricing", "2026-12-28T09:30:00"], ["price_fix", "2026-12-28T10:00:00"], ["printing", "2026-12-28T11:00:00"], ["picking", "2026-12-31T11:01:00"], ["ready", "2026-12-31T12:00:00"], ["shipped", "2026-12-31T13:00:00"]].map(([s, time]) => ({ s, at: iso(time), by: 1 }));
  const progress = api.salesOrderProgress(stages, clock, at("2027-01-20T12:00:00"));
  assert.deepEqual(progress.minutes, [null, 30, 90, 1621, 59, 60]); assert.deepEqual(progress.late, [false, false, false, true, false, false]); assert.equal(progress.done, true);
  assert.equal(api.salesOrderProgress(stages.slice(0, 1), clock, at("2026-12-28T09:13:00")).total, 13);
});
