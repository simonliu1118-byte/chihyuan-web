import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

let api, folder;
before(async () => {
  folder = await mkdtemp(join(process.cwd(), ".tmp-finance-"));
  await build({ stdin: { contents: `export { handleFinanceRoute } from "./worker/http/finance-routes";
    export { handleHomeHubRoute } from "./worker/http/home-hub-routes";
    export { receivableSnapshotStatements, scheduleFinanceRefresh, payableSnapshotStatements, readReceivables, readFinanceSync } from "./worker/finance/erp-snapshots";
    export { matchesBank, shortBankName } from "./shared/bank-names";
    export { splitCustomerNameTag } from "./shared/customer-name-tag";`, resolveDir: resolve("."), loader: "ts" },
    outfile: join(folder, "finance.mjs"), bundle: true, platform: "node", format: "esm", external: ["cloudflare:workers"] });
  api = await import(pathToFileURL(join(folder, "finance.mjs")).href);
});
after(() => rm(folder, { recursive: true, force: true }));

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 10, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xda, 0, 2, 0, 0xff, 0xd9]);
function setup() {
  const f = botCenterFixture("USER"), files = new Map();
  f.env.ITEM_FILES = { put: async (key, body) => { files.set(key, body); }, get: async key => files.has(key) ? { body: files.get(key) } : null, delete: async key => { files.delete(key); } };
  const db = f.env.DB, me = f.sql.prepare("SELECT id FROM app_members ORDER BY id LIMIT 1").get()?.id;
  const send = async (path, init = {}) => {
    const response = await api.handleFinanceRoute(new Request("https://x.test/api/business/finance/" + path, { ...init, headers: { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64), ...init.headers } }), f.env, "r1");
    if (response.headers.get("content-type")?.startsWith("image/")) return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
    const body = await response.json(); return { status: response.status, data: body.data, error: body.error };
  };
  const post = (path, json) => send(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
  const form = (payload, photo) => { const body = new FormData(); body.set("payload", JSON.stringify(payload)); if (photo) body.set("photo", new Blob([photo], { type: "image/jpeg" })); return body; };
  const member = () => me ?? f.sql.prepare("SELECT id FROM app_members ORDER BY id LIMIT 1").get().id;
  const grant = (...codes) => { for (const code of codes) f.sql.prepare("INSERT OR REPLACE INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(?,?,1,?)").run(member(), code, "2026-12-01T00:00:00.000Z"); };
  const revoke = code => f.sql.prepare("DELETE FROM app_member_module_access WHERE module_code=?").run(code);
  const customer = (no, name) => Number(f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES(?,?,'2026-01-01','2026-01-01') RETURNING id").get(no, name).id);
  return { ...f, db, files, send, post, form, grant, revoke, customer, member };
}
/** 對帳一定要有收款單號（V0.35.8）；單別先放進財務設定。 */
const RC = { bills: [], receiptNo: "X09A-20261215003" };
const kindsReady = f => f.sql.exec(`INSERT INTO finance_settings(id,document_kinds_json,revision,updated_at,updated_by) VALUES(1,'{"bill":[],"receipt":[{"code":"X09A","name":"","isActive":true}]}',1,'2026-12-01',NULL)`);
const directory = f => f.sql.exec("INSERT INTO hr_bank_directory VALUES('007','0937','第一商業銀行','營業部'),('007','0948','第一商業銀行','安和分行'),('614','0111','二林鎮農會','本會'),('614','0222','秀水鄉農會','本會')");
const bill = (customerCode, customerName, billNo, unpaid) => ({ customerCode, customerName, date: "2026-12-01", billNo, salespersonCode: "S1", salespersonName: "業務甲", invoiceNo: "AB1",
  currency: "NTD", receivable: unpaid, receivableTax: "0", unpaid, vouchers: [{ voucherNo: "231A-20261201001", date: "2026-12-01", amount: unpaid, tax: "0" }] });
const store = async (f, result, now = "2026-12-29T18:00:00.000Z") => f.db.batch(await api.receivableSnapshotStatements(f.db, { status: "DONE", truncated: false, error: null, bills: [], ...result }, now));
const notice = (customerId, extra = {}) => ({ customerId, method: "TRANSFER", amount: 3000, receivedDate: "2026-12-20", accountTail: "12345", checkNo: "", bank: "", dueDate: null, billNo: "", note: "", confirmDuplicate: false, ...extra });

test("三頁各自的權限，沒有權限看不到", async () => {
  const f = setup();
  for (const path of ["receivables", "receipts", "payables", "customers?q=A"]) assert.equal((await f.send(path)).status, 403, path);
  f.grant("FINANCE_PAYABLE");
  assert.equal((await f.send("payables")).status, 200);
  assert.equal((await f.send("receivables")).status, 403);
  assert.equal((await f.send("receipts")).status, 403);
});

test("未收款整份更新；失敗、沒抓完整、空白都保留前一份", async () => {
  const f = setup(); f.grant("ERP_RECEIVABLE_QUERY");
  await store(f, { bills: [bill("C1", "甲", "B1", "1,000"), bill("C1", "甲", "B2", "-200"), bill("C2", "乙", "B3", "50")] });
  let list = (await f.send("receivables")).data;
  assert.deepEqual(list.customers.map(c => [c.code, c.unpaid, c.bills.length]), [["C1", 800, 2], ["C2", 50, 1]]);
  assert.equal(list.sync.fetchedAt, "2026-12-29T18:00:00.000Z");
  await store(f, { status: "FAILED", error: "ERP 沒有開啟" }); await store(f, { truncated: true, bills: [bill("C9", "壬", "B9", "1")] }); await store(f, { status: "NOT_FOUND" });
  list = (await f.send("receivables")).data;
  assert.equal(list.customers.length, 2); assert.equal(list.sync.fetchedAt, "2026-12-29T18:00:00.000Z"); assert.match(list.sync.error, /保留前一份/);
  await store(f, { bills: [bill("C2", "乙", "B3", "50")] }, "2026-12-30T18:00:00.000Z");
  list = (await f.send("receivables")).data;
  assert.deepEqual(list.customers.map(c => c.code), ["C2"], "沖帳後 ERP 沒有的客戶會消失"); assert.equal(list.sync.error, null);
  assert.deepEqual((await f.send("receivables/customers/C2")).data.customers.map(c => c.code), ["C2"]);
  assert.deepEqual((await f.send("receivables/customers/C1")).data.customers, []);
});

test("立即更新共用同一個工作；公司電腦沒連線不會排進去", async () => {
  const f = setup(); f.grant("ERP_RECEIVABLE_QUERY");
  assert.equal((await f.post("receivables/refresh", {})).error.code, "ERP_AGENT_OFFLINE");
  f.sql.prepare("INSERT OR REPLACE INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,'1.4.9','READY')").run(new Date().toISOString());
  assert.equal((await f.post("receivables/refresh", {})).data.running, true);
  assert.equal((await f.post("receivables/refresh", {})).data.running, true);
  const jobs = f.sql.prepare("SELECT query_type,receivable_scope,target_code FROM erp_item_queries").all();
  assert.deepEqual(jobs.map(row => ({ ...row })), [{ query_type: "RECEIVABLE", receivable_scope: "ALL", target_code: null }]);
});

test("每晚自動更新：今天成功過就不再跑，失敗隔三小時再試", async () => {
  const f = setup(), jobs = () => f.sql.prepare("SELECT COUNT(*) n FROM erp_item_queries").get().n;
  const at = iso => { f.sql.prepare("INSERT OR REPLACE INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,'1.4.9','READY')").run(iso); return api.scheduleFinanceRefresh(f.db, "RECEIVABLE", Date.parse(iso)); };
  await api.scheduleFinanceRefresh(f.db, "RECEIVABLE", Date.parse("2026-12-29T18:05:00.000Z")); assert.equal(jobs(), 0, "電腦沒開不排");
  await at("2026-12-29T18:10:00.000Z"); assert.equal(jobs(), 1);
  await at("2026-12-29T18:15:00.000Z"); assert.equal(jobs(), 1, "還在跑");
  f.sql.prepare("UPDATE erp_item_queries SET status='EXPIRED'").run();
  await at("2026-12-29T19:00:00.000Z"); assert.equal(jobs(), 1, "三小時內不重試");
  await at("2026-12-29T21:15:00.000Z"); assert.equal(jobs(), 2);
  f.sql.prepare("UPDATE erp_item_queries SET status='DONE'").run(); await store(f, { bills: [bill("C1", "甲", "B1", "1")] }, "2026-12-29T21:20:00.000Z");
  await at("2026-12-30T17:55:00.000Z"); assert.equal(jobs(), 2, "隔天 02:00 前不跑");
  await at("2026-12-30T18:05:00.000Z"); assert.equal(jobs(), 3);
});

test("匯款：業務通知、會計提醒、業務回覆、對帳；ERP 沖帳不影響通知", async () => {
  const f = setup(); kindsReady(f); f.grant("FINANCE_RECEIPT_NOTICE"); const id = f.customer("C1", "甲診所");
  assert.deepEqual((await f.send("customers?q=" + encodeURIComponent("甲"))).data.map(c => c.customerNo), ["C1"]);
  assert.equal((await f.send("receipts", { method: "POST", body: f.form(notice(id, { accountTail: "12" })) })).status, 422);
  const made = await f.send("receipts", { method: "POST", body: f.form(notice(id), JPEG) });
  assert.equal(made.status, 201); assert.equal(made.data.status, "PENDING"); assert.equal(f.files.size, 1);
  assert.equal((await f.send(`receipts/${made.data.id}/photo`)).bytes.length, JPEG.length);
  assert.equal((await f.send("receipts", { method: "POST", body: f.form(notice(id)) })).error.code, "RECEIPT_DUPLICATE");
  assert.equal((await f.send("receipts", { method: "POST", body: f.form(notice(id, { confirmDuplicate: true })) })).status, 201);
  const act = (row, action, note = "") => f.post(`receipts/${row.id}/actions`, { revision: row.revision, action, note, ...(action === "reconcile" ? RC : {}) });
  assert.equal((await act(made.data, "reconcile")).status, 403, "業務不能自己對帳");
  f.grant("FINANCE_RECONCILE", "ERP_RECEIVABLE_QUERY"); await store(f, { bills: [bill("C1", "甲診所", "B1", "4000")] });
  assert.equal((await act(made.data, "remind")).status, 422, "提醒要寫內容");
  const reminded = (await act(made.data, "remind", "少 1000")).data;
  assert.equal(reminded.attention, "REMINDED"); assert.equal(reminded.status, "PENDING"); assert.equal(reminded.unread, true); assert.equal(reminded.customerUnpaid, 4000);
  assert.equal((await act(made.data, "reconcile")).status, 409, "舊畫面不能蓋掉新狀態");
  const replied = (await act(reminded, "reply", "診所明天補")).data;
  assert.equal(replied.attention, "REPLIED"); assert.equal(replied.unread, false);
  const done = (await act(replied, "reconcile", "補足")).data;
  assert.equal(done.status, "RECONCILED"); assert.deepEqual(done.events.map(e => e.action), ["create", "remind", "reply", "reconcile"]);
  assert.equal((await f.send(`receipts/${done.id}`, { method: "PATCH", body: f.form({ ...notice(id), revision: done.revision }) })).error.code, "RECEIPT_STATE");
  assert.equal((await act(done, "undo")).data.status, "PENDING");
  await store(f, { bills: [bill("C2", "乙", "B2", "1")] });
  assert.equal((await f.send("receipts?scope=open")).data.rows.length, 2);
  assert.ok(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='finance_receipt'").get().n >= 6);
});

test("票據保留到兌現；跳票通知業務並等會計結案", async () => {
  const f = setup(); kindsReady(f); f.grant("FINANCE_RECEIPT_NOTICE", "FINANCE_RECONCILE"); const id = f.customer("C1", "甲診所");
  assert.equal((await f.send("receipts", { method: "POST", body: f.form(notice(id, { method: "CHECK" })) })).status, 422);
  let row = (await f.send("receipts", { method: "POST", body: f.form(notice(id, { method: "CHECK", checkNo: "AA1", bank: "一銀", dueDate: "2026-12-28" })) })).data;
  assert.equal(row.accountTail, "", "票據不留末五碼");
  const act = async (action, note = "") => { const r = await f.post(`receipts/${row.id}/actions`, { revision: row.revision, action, note, ...(action === "reconcile" ? RC : {}) }); if (r.data) row = r.data; return r; };
  assert.equal((await act("clear")).status, 409); await act("reconcile"); assert.equal(row.status, "AWAITING");
  assert.equal((await f.send("receipts?scope=open")).data.rows.length, 1, "兌現前都在待處理");
  await act("clear"); assert.equal(row.status, "CLEARED"); await act("undo"); assert.equal(row.status, "AWAITING");
  await act("bounce", "存款不足"); assert.equal(row.status, "BOUNCED"); assert.equal(row.unread, true);
  const bell = async () => (await (await api.handleHomeHubRoute(new Request("https://x.test/api/hub/reminders", { headers: { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64) } }), f.env, "r")).json()).data;
  let b = await bell(); assert.deepEqual(b.items.filter(i => i.kind === "finance").map(i => i.id).sort(), ["bounced", "mine"]); assert.equal(b.counts.finance, 2);
  await f.post(`receipts/${row.id}/seen`, {}); b = await bell(); assert.equal(b.counts.finance, 1);
  assert.equal((await act("close")).status, 422, "結案要寫處理結果"); await act("close", "改匯款"); assert.equal(row.status, "CLOSED");
  assert.equal((await f.send("receipts?scope=done")).data.rows.length, 1);
});

async function bouncedCheck(f) {
  kindsReady(f);
  const id = f.customer("C1", "甲診所");
  const act = async (row, action, extra = {}) => f.post(`receipts/${row.id}/actions`, { revision: row.revision, action, note: "", ...extra });
  const made = (await f.send("receipts", { method: "POST", body: f.form(notice(id, { method: "CHECK", checkNo: "AA1", dueDate: "2026-12-28" })) })).data;
  const waiting = (await act(made, "reconcile", RC)).data, row = (await act(waiting, "bounce")).data;
  const replace = (old, extra = {}) => f.send("receipts", { method: "POST", body: f.form(notice(id, { replaces: { id: old.id, revision: old.revision }, ...extra })) });
  return { id, act, row, replace, read: async key => (await f.send("receipts/" + key)).data };
}
test("跳票重新提示：換新日期回到待兌現，記次數；回上一步逐步退回", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE", "FINANCE_RECONCILE"); const { act, row } = await bouncedCheck(f);
  assert.equal(row.bounceCount, 1);
  assert.equal((await act(row, "represent")).status, 422, "提示日期必填");
  const again = (await act(row, "represent", { dueDate: "2027-01-10", note: "客戶已補款" })).data;
  assert.equal(again.status, "AWAITING"); assert.equal(again.dueDate, "2027-01-10"); assert.equal(again.bounceCount, 1);
  assert.equal(again.events.at(-1).body, "提示日期 2027/01/10　客戶已補款");
  const twice = (await act(again, "bounce")).data; assert.equal(twice.bounceCount, 2);
  let back = (await act(twice, "undo")).data; assert.deepEqual([back.status, back.bounceCount], ["AWAITING", 1]);
  back = (await act(back, "undo")).data; assert.deepEqual([back.status, back.bounceCount], ["BOUNCED", 1], "重新提示過的票退回跳票，不是待對帳");
  back = (await act(back, "undo")).data; assert.deepEqual([back.status, back.bounceCount], ["AWAITING", 0]);
  assert.equal((await act(back, "undo")).data.status, "PENDING");
});
test("跳票改匯款補收：原票結案、兩筆相連；撤回補收原票回到跳票", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE", "FINANCE_RECONCILE"); const { act, row, replace, read } = await bouncedCheck(f);
  assert.equal((await replace({ ...row, revision: row.revision - 1 })).status, 409);
  const made = await replace(row, { customerId: 999999 });
  assert.equal(made.status, 201, "同客戶同金額不算重複，客戶沿用原票"); assert.deepEqual(made.data.replaces, { id: row.id, checkNo: "AA1", receiptNo: RC.receiptNo }); assert.equal(made.data.customerName, "甲診所");
  let old = await read(row.id); assert.equal(old.status, "CLOSED"); assert.deepEqual(old.replacedBy, { id: made.data.id, method: "TRANSFER" });
  assert.equal((await replace(old)).error.code, "RECEIPT_STATE", "同一張跳票不能補收兩次");
  assert.match((await act(old, "undo")).error.message, /先撤回/);
  await act(made.data, "withdraw"); old = await read(row.id);
  assert.equal(old.status, "BOUNCED"); assert.equal(old.replacedBy, null); assert.equal(old.events.at(-1).body, "補收的通知已撤回");
  assert.equal((await replace(old, { method: "CASH" })).status, 201, "撤回後可以再補收");
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM finance_receipt_notices").get().n, 3);
});
test("補收跳票的權限：會計代填仍算原業務的；業務不能重新提示或結案，也不能動別人的", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE", "FINANCE_RECONCILE"); const { act, row, replace } = await bouncedCheck(f);
  f.revoke("FINANCE_RECONCILE");
  assert.equal((await act(row, "represent", { dueDate: "2027-01-10" })).status, 403); assert.equal((await act(row, "close", { note: "x" })).status, 403);
  const other = Number(f.sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES('other','Z9','別的業務',1,'2026-01-01','2026-01-01') RETURNING id").get().id);
  f.sql.prepare("UPDATE finance_receipt_notices SET created_by=?").run(other);
  assert.equal((await replace(row)).status, 404);
  f.revoke("FINANCE_RECEIPT_NOTICE"); f.grant("FINANCE_RECONCILE");
  const made = await replace(row); assert.equal(made.status, 201); assert.equal(made.data.createdBy, other);
  assert.equal((await f.send("receipts", { method: "POST", body: f.form(notice(1)) })).status, 403, "只有對帳權限不能新增一般通知");
});

test("選客戶時帶出最近一張票據的銀行與分行；撤回的、匯款的、別的客戶的不算", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE"); directory(f);
  const a = f.customer("C1", "甲診所"), b = f.customer(null, "甲未建檔"), check = { method: "CHECK", accountTail: "", dueDate: "2027-01-31" };
  const bankOf = async id => (await f.send("customers?q=" + encodeURIComponent("甲"))).data.find(c => c.id === id).lastBank;
  const add = async (id, extra) => { const r = await f.send("receipts", { method: "POST", body: f.form(notice(id, extra)) }); assert.ok(r.data, JSON.stringify(r.error)); return r.data; };
  const first = { bankCode: "007", bank: "第一銀行", branchCode: "0948", branch: "安和分行" };
  assert.equal(await bankOf(a), null);
  await add(a, { ...check, checkNo: "A1", ...first, amount: 100 });
  await add(a, { amount: 200 });
  await add(a, { ...check, checkNo: "A2", bank: "", amount: 300 });
  assert.deepEqual(await bankOf(a), first);
  assert.equal(await bankOf(b), null);
  const latest = await add(a, { ...check, checkNo: "A3", bankCode: "614", bank: "二林鎮農會", branchCode: "", branch: "", amount: 500 });
  assert.equal((await bankOf(a)).bank, "二林鎮農會");
  f.sql.prepare("UPDATE finance_receipt_notices SET status='WITHDRAWN' WHERE id=?").run(latest.id);
  assert.deepEqual(await bankOf(a), first);
  const plan = f.sql.prepare("EXPLAIN QUERY PLAN SELECT n.bank FROM finance_receipt_notices n WHERE n.customer_id=1 AND n.method='CHECK' AND n.bank<>'' AND n.status<>'WITHDRAWN' ORDER BY n.id DESC LIMIT 1").all();
  assert.match(JSON.stringify(plan), /idx_finance_receipts_last_bank/); assert.doesNotMatch(JSON.stringify(plan), /TEMP B-TREE/);
});

test("銀行用簡稱、分行跟著銀行；同代碼的農會分得開，對不上清單就擋", async () => {
  const f = setup(); assert.equal((await f.send("banks")).status, 403); f.grant("FINANCE_RECEIPT_NOTICE");
  assert.deepEqual((await f.send("banks")).data, []);
  const id = f.customer("C1", "甲"), check = { method: "CHECK", accountTail: "", dueDate: "2027-01-31", checkNo: "A1" };
  const add = extra => f.send("receipts", { method: "POST", body: f.form(notice(id, { ...check, ...extra })) });
  assert.equal((await add({ bank: "手寫銀行", branch: "手寫分行", amount: 1 })).data.branch, "手寫分行");
  directory(f);
  assert.deepEqual((await f.send("banks")).data.map(b => [b.code, b.name]), [["007", "第一銀行"], ["614", "二林鎮農會"], ["614", "秀水鄉農會"]]);
  const branches = (code, name) => f.send("banks?" + new URLSearchParams({ bank: code, name }));
  assert.deepEqual((await branches("007", "第一銀行")).data.map(b => b.name), ["營業部", "安和分行"]);
  assert.deepEqual((await branches("614", "秀水鄉農會")).data.map(b => b.code), ["0222"]);
  assert.equal((await branches("007", "第二銀行")).status, 422);
  assert.equal((await add({ bankCode: "007", bank: "第一商業銀行", amount: 2 })).status, 422);
  assert.equal((await add({ bankCode: "614", bank: "二林鎮農會", branchCode: "0222", amount: 3 })).status, 422);
  const saved = (await add({ bankCode: "614", bank: "秀水鄉農會", branchCode: "0222", branch: "亂填", amount: 4 })).data;
  assert.deepEqual([saved.bank, saved.branch], ["秀水鄉農會", "本會"]);
});

test("搜尋客戶與選銀行不掃整張表", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE"); directory(f); f.customer("C1", "甲診所"); const gone = f.customer("C2", "甲已刪");
  f.sql.prepare("UPDATE customers SET erp_missing_since='2026-01-02' WHERE id=?").run(gone);
  f.sql.exec(`INSERT INTO hr_bank_directory_lists VALUES('','',4,'[{"code":"007","name":"第一商業銀行"}]'),('007','第一商業銀行',2,'[{"code":"0948","name":"安和分行"}]')`);
  await f.send("customers?q=" + encodeURIComponent("甲"));
  const seen = [], prepare = f.env.DB.prepare.bind(f.env.DB); f.env.DB.prepare = sql => { seen.push(sql); return prepare(sql); };
  assert.deepEqual((await f.send("customers?q=" + encodeURIComponent("甲"))).data.map(c => c.customerNo), ["C1"]);
  const added = f.customer("C3", "甲新增"); f.sql.prepare("UPDATE customers SET updated_at=? WHERE id=?").run(new Date().toISOString(), added);
  assert.deepEqual((await f.send("customers?q=" + encodeURIComponent("甲"))).data.map(c => c.customerNo), ["C1", "C3"], "剛新增的客戶也找得到");
  assert.equal((await f.send("banks")).data.length, 1);
  assert.deepEqual((await f.send("banks?" + new URLSearchParams({ bank: "007", name: "第一銀行" }))).data.map(b => b.name), ["安和分行"]);
  for (const sql of seen.filter(s => /customers|list_snapshots|hr_bank/.test(s) && /^\s*SELECT/.test(s))) {
    const plan = f.sql.prepare("EXPLAIN QUERY PLAN " + sql).all().map(row => row.detail).join("\n");
    assert.doesNotMatch(plan, /SCAN (t|customers|hr_bank_directory|n|finance_receipt_notices)\b(?!.*USING)/, sql + "\n" + plan);
  }
  assert.ok(!seen.some(sql => /FROM hr_bank_directory\b/.test(sql)));
});

test("結帳單號、收款單號由會計對帳時填，業務新增時不收", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE"); f.grant("FINANCE_RECONCILE");
  const made = (await f.send("receipts", { method: "POST", body: f.form(notice(f.customer("C1", "甲"), { billNo: "X01A-20261201001" })) })).data;
  assert.equal(made.billNo, "");
  const empty = (await f.send("document-kinds")).data; assert.deepEqual(empty, { receipt: [], revision: 0 }, "程式不帶任何單別");
  const put = (list, rows, revision) => f.send("document-kinds", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ list, rows, revision }) });
  assert.equal((await put("bill", [{ code: "X01A" }], 0)).status, 422, "結帳單單別已不用設定（使用者 2026-12-30）");
  assert.equal((await put("receipt", [{ code: "X01A" }, { code: "x01a" }], 0)).status, 422);
  assert.equal((await put("receipt", [{ code: "單別" }], 0)).status, 422);
  assert.equal((await put("receipt", [{ code: "x09a", name: "甲門市" }, { code: "X03A" }, { code: "X04A", isActive: false }], 0)).data.revision, 1);
  assert.equal((await put("receipt", [{ code: "X09A" }], 0)).status, 409);
  const saved = (await put("receipt", [{ code: "X09A", name: "甲門市" }, { code: "X04A", isActive: false }], 1)).data;
  assert.deepEqual(saved, { receipt: [{ code: "X09A", name: "甲門市", isActive: true }, { code: "X04A", name: "", isActive: false }], revision: 2 });
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='finance_setting.updated'").get().n, 2);
  const act = (row, action, extra) => f.post(`receipts/${row.id}/actions`, { revision: row.revision, action, note: "", ...extra });
  await store(f, { bills: [bill("C1", "甲", "X01A-20261201001", "2,000"), bill("C1", "甲", "X03A-20261201002", "1,000"), bill("C2", "乙", "X01A-20261201009", "5")] });
  assert.deepEqual((await f.send(`receipts/${made.id}/bills`)).data.map(b => [b.no, b.unpaid]), [["X01A-20261201001", 2000], ["X03A-20261201002", 1000]], "只列這位客戶的");
  const good = { bills: ["X01A-20261201001", "X03A-20261201002"], receiptNo: "X09A-20261215003" };
  for (const bad of [{ receiptNo: "" }, { receiptNo: undefined }, { receiptNo: "X01A-20261201001" }, { receiptNo: "X09A-2026120100" }, { bills: undefined }])
    assert.equal((await act(made, "reconcile", { ...good, ...bad })).status, 422, JSON.stringify(bad));
  assert.equal((await act(made, "reconcile", { ...good, bills: ["X01A-20261201009"] })).status, 409, "別的客戶的結帳單不能勾");
  const done = (await act(made, "reconcile", good)).data;
  assert.deepEqual([done.status, done.billNo, done.receiptNo, done.differenceAs], ["RECONCILED", "X01A-20261201001、X03A-20261201002", "X09A-20261215003", null]);
  const audit = JSON.parse(f.sql.prepare("SELECT after_json FROM audit_events WHERE action='finance_receipt.reconcile'").get().after_json);
  assert.equal(audit.receiptNo, "X09A-20261215003");
  const back = (await act(done, "undo")).data; assert.equal(back.receiptNo, "X09A-20261215003", "回上一步保留單號，可以再改");
  assert.equal((await put("receipt", [], 2)).status, 200);
  await store(f, { bills: [bill("C1", "甲", "X03A-20261201002", "1,000")] });
  assert.equal((await act(back, "reconcile", { ...good, bills: ["X03A-20261201002"], differenceAs: "CREDIT" })).data.billNo, done.billNo, "單別刪掉、結帳單沖掉後，已填的單號照樣保留");
});

async function reconciled(amount, bills) {
  const f = setup(); kindsReady(f); f.grant("FINANCE_RECEIPT_NOTICE", "FINANCE_RECONCILE");
  const id = f.customer("C1", "甲"), erp = (...rows) => store(f, { bills: [...rows.map(([no, unpaid]) => bill("C1", "甲", no, String(unpaid))), bill("C9", "壬", "Z9", "1")] });
  await erp(...bills);
  const made = (await f.send("receipts", { method: "POST", body: f.form(notice(id, { amount })) })).data;
  const act = async (row, action, extra = {}) => f.post(`receipts/${row.id}/actions`, { revision: row.revision, action, note: "", ...extra });
  const settle = (differenceAs, row = made) => act(row, "reconcile", { ...RC, bills: bills.map(([no]) => no), differenceAs });
  const scope = async name => (await f.send("receipts?scope=" + name)).data.rows.map(row => row.id);
  return { f, made, erp, act, settle, scope, read: async () => (await f.send("receipts/" + made.id)).data };
}
test("對帳後結帳單沖掉就完成，還在就回到待處理並顯示未收", async () => {
  const { made, erp, settle, scope, read, f, act } = await reconciled(4500, [["B1", 4500]]);
  await settle(null); assert.deepEqual([await scope("open"), await scope("done")], [[], [made.id]]);
  await erp(["B1", 4500]); assert.equal((await read()).unsettled, 4500); assert.deepEqual([await scope("open"), await scope("done")], [[made.id], []]);
  await erp(["B1", 500]); assert.equal((await read()).unsettled, 500, "金額相符就該整張沖掉");
  await erp(); assert.equal((await read()).unsettled, null); assert.deepEqual(await scope("open"), []);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM finance_receipt_notices WHERE erp_check IS NOT NULL").get().n, 0, "完成後不再檢查");
  await act(await read(), "undo"); assert.equal((await read()).status, "PENDING");
});
test("溢收可以先不選，掛在待處理；選了才結案", async () => {
  const { made, erp, act, settle, scope, read, f } = await reconciled(5000, [["B1", 4500]]);
  assert.equal((await settle("PARTIAL")).status, 422, "溢收不能選少收的處理方式");
  const open = (await settle(null)).data; assert.equal(open.differenceAs, "OPEN"); assert.equal(open.events.at(-1).body, "溢收 500（待處理）");
  await erp(); assert.deepEqual(await scope("open"), [made.id], "沖帳了，差額還沒決定仍留著");
  const bell = (await (await api.handleHomeHubRoute(new Request("https://x.test/api/hub/reminders", { headers: { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64) } }), f.env, "r")).json()).data;
  assert.deepEqual(bell.items.filter(i => i.kind === "finance").map(i => i.id), ["difference"]);
  const asked = (await act(open, "remind", { note: "要抵還是退" })).data; assert.equal(asked.attention, "REMINDED");
  assert.equal((await act(asked, "difference")).status, 422);
  const done = (await act(asked, "difference", { differenceAs: "REFUND" })).data; assert.equal(done.status, "RECONCILED"); assert.equal(done.events.at(-1).body, "溢收 500（退款）");
  assert.deepEqual([await scope("open"), await scope("done")], [[], [made.id]]); assert.equal((await act(done, "difference", { differenceAs: "CREDIT" })).status, 409);
  assert.equal((await act(await read(), "undo")).data.differenceAs, null);
});
test("少收：尾款還會再付的剩餘未收是正常；扣匯費的要沖到沒有", async () => {
  const a = await reconciled(4000, [["B1", 4500]]);
  const open = (await a.settle(null)).data; await a.erp(["B1", 500]); assert.equal((await a.read()).unsettled, null, "還沒決定時，金額有變少先不算沒沖");
  await a.act(open, "difference", { differenceAs: "PARTIAL" }); await a.erp(["B1", 500]); assert.deepEqual(await a.scope("open"), []);
  const b = await reconciled(4000, [["B1", 4500]]);
  const later = (await b.settle(null)).data; await b.erp(["B1", 500]);
  await b.act(later, "difference", { differenceAs: "DEDUCT" }); await b.erp(["B1", 500]); assert.equal((await b.read()).unsettled, 500);
  await b.erp(); assert.deepEqual(await b.scope("open"), []);
  const c = await reconciled(4000, [["B1", 4500]]); await c.settle("PARTIAL"); await c.erp(["B1", 4500]); assert.equal((await c.read()).unsettled, 4500, "完全沒變少就是沒沖");
});

test("銀行簡稱與俗稱搜尋", () => {
  for (const [code, full, short] of [["007", "第一商業銀行", "第一銀行"], ["013", "國泰世華商業銀行", "國泰世華銀行"], ["017", "兆豐國際商業銀行", "兆豐銀行"], ["081", "匯豐（台灣）商業銀行", "匯豐銀行"],
    ["020", "日商瑞穗銀行台北分行", "瑞穗銀行"], ["022", "美國銀行台北分行", "美國銀行"], ["029", "新加坡商大華銀行台北分行", "大華銀行"], ["380", "大陸商中國銀行臺北分行", "中國銀行"], ["053", "台中商業銀行", "台中銀行"],
    ["060", "兆豐票券金融股份有限公司", "兆豐票券"], ["700", "中華郵政股份有限公司", "郵局"], ["624", "澎湖縣農會信用部", "澎湖縣農會"], ["119", "淡水第一信用合作社", "淡水第一信合社"], ["004", "臺灣銀行", "臺灣銀行"]])
    assert.equal(api.shortBankName(code, full), short);
  const first = { code: "007", name: "第一銀行", fullName: "第一商業銀行" };
  for (const query of ["第一", "一銀", "007", "第一商業銀行"]) assert.ok(api.matchesBank(first, query, true), query);
  assert.ok(api.matchesBank({ code: "004", name: "臺灣銀行" }, "台灣銀行", true));
  assert.equal(api.matchesBank(first, "二銀", true), false);
});

test("業務只看得到自己的通知", async () => {
  const f = setup(); f.grant("FINANCE_RECEIPT_NOTICE"); await f.send("receipts");
  const other = Number(f.sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,created_at,updated_at) VALUES('other','E9','乙','2026-01-01','2026-01-01') RETURNING id").get().id);
  const id = Number(f.sql.prepare(`INSERT INTO finance_receipt_notices(customer_no,customer_name,method,amount,received_date,created_at,created_by,updated_at)
    VALUES('C1','甲','CASH',10,'2026-12-01','2026-12-01',?,'2026-12-01') RETURNING id`).get(other).id);
  assert.deepEqual((await f.send("receipts")).data.rows, []); assert.equal((await f.send("receipts/" + id)).status, 404); assert.equal((await f.send(`receipts/${id}/photo`)).status, 404);
  f.grant("FINANCE_RECONCILE"); assert.equal((await f.send("receipts")).data.rows.length, 1);
  assert.equal((await f.post(`receipts/${id}/actions`, { revision: 1, action: "withdraw" })).status, 403);
});

test("應付：人工標記台北代付、金額變動提示、ERP 已無此單仍留著、可取消", async () => {
  const f = setup(); f.grant("FINANCE_PAYABLE");
  const add = (no, amount) => f.sql.prepare("INSERT INTO finance_payables(payable_no,supplier_no,supplier_name,document_date,invoice_no,amount) VALUES(?,'S1','供應商甲','2026-11-01','',?)").run(no, amount);
  add("P1", 100); add("P2", -20); add("P3", 5);
  const mark = (payableNos, extra = {}) => f.post("payables/marks", { payableNos, mark: "TAIPEI", method: "TRANSFER", paidDate: "2026-12-01", note: "", ...extra });
  assert.equal((await mark(["P1"], { paidDate: "" })).status, 422); assert.equal((await mark(["沒有"])).status, 409);
  let rows = (await mark(["P1", "P2"])).data.rows;
  assert.deepEqual(rows.map(r => r.mark?.mark ?? null), ["TAIPEI", "TAIPEI", null]);
  assert.equal((await mark(["P3"], { mark: "PLANNED" })).status, 422);
  rows = (await mark(["P3"], { mark: "RECONCILED", method: "CHECK", paidDate: null })).data.rows; assert.equal(rows[2].mark.paidDate, null);
  f.sql.exec("UPDATE finance_payables SET amount=150 WHERE payable_no='P1'; DELETE FROM finance_payables WHERE payable_no IN ('P2','P3')");
  rows = (await f.send("payables")).data.rows;
  assert.deepEqual(rows.map(r => [r.payableNo, r.amount, r.inErp, r.mark.amount]), [["P1", 150, true, 100], ["P2", -20, false, -20]], "已對帳的，ERP 沒有了就不列");
  rows = (await mark(["P1"])).data.rows; assert.equal(rows[0].mark.amount, 150);
  rows = (await f.post("payables/marks/clear", { payableNos: ["P1", "P2"] })).data.rows; assert.deepEqual(rows.map(r => [r.payableNo, r.mark]), [["P1", null]]);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='finance_payable'").get().n, 4);
});

const payable = (payableNo, unpaid, extra = {}) => ({ supplierNo: "S1", supplierName: "供應商甲", date: "2026-11-01", payableNo, invoiceNo: "", tax: 5, unpaid, vouchers: [["341X-20261101001", "2026-11-01", 95, 5]], ...extra });
test("應付整份更新：沖掉的單子連同已對帳、已付款標記一起消失，台北代付留著；失敗保留前一份", async () => {
  const f = setup(); f.grant("FINANCE_PAYABLE");
  const store = async result => f.db.batch(await api.payableSnapshotStatements(f.db, { status: "DONE", truncated: false, error: null, bills: [], ...result }, "2026-12-29T18:10:00.000Z"));
  await store({ bills: [payable("P1", 100), payable("P2", 200), payable("P3", -30), payable("P4", 40)] });
  for (const [no, mark] of [["P1", "RECONCILED"], ["P2", "PAID"], ["P3", "TAIPEI"]])
    assert.equal((await f.post("payables/marks", { payableNos: [no], mark, method: null, paidDate: mark === "RECONCILED" ? null : "2026-12-01", note: "" })).status, 200, mark);
  assert.equal((await f.post("payables/marks", { payableNos: ["P1"], mark: "PAID", method: null, paidDate: null, note: "" })).status, 422, "已付款要有日期");
  await store({ status: "FAILED", error: "ERP 沒有開啟" }); await store({ truncated: true, bills: [payable("P9", 1)] }); await store({ status: "NOT_FOUND" });
  let list = (await f.send("payables")).data;
  assert.equal(list.rows.length, 4); assert.match(list.sync.error, /保留前一份/); assert.deepEqual(list.rows[0].vouchers, [["341X-20261101001", "2026-11-01", 95, 5]]); assert.equal(list.rows[0].tax, 5);
  await store({ bills: [payable("P4", 40)] }); list = (await f.send("payables")).data;
  assert.deepEqual(list.rows.map(r => [r.payableNo, r.inErp, r.mark?.mark ?? null]), [["P3", false, "TAIPEI"], ["P4", true, null]]); assert.equal(list.sync.error, null);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM finance_payable_marks").get().n, 1);
});
test("應付立即同步：查詢程式太舊不排，新版才排；排程也一樣", async () => {
  const f = setup(); f.grant("FINANCE_PAYABLE");
  const jobs = () => f.sql.prepare("SELECT COUNT(*) n FROM erp_item_queries WHERE query_type='PAYABLE'").get().n;
  const agent = version => f.sql.prepare("INSERT OR REPLACE INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,?,'IDLE')").run(new Date().toISOString(), version);
  agent("1.4.9"); assert.equal((await f.post("payables/refresh", {})).status, 409); assert.equal(jobs(), 0);
  agent("1.4.10"); const started = await f.post("payables/refresh", {}); assert.equal(started.status, 202); assert.equal(started.data.running, true); assert.equal(jobs(), 1);
  assert.equal((await f.post("payables/refresh", {})).status, 202); assert.equal(jobs(), 1, "已經在跑就共用");
  assert.equal(f.sql.prepare("SELECT kind FROM finance_erp_snapshots").get().kind, "PAYABLE");
});
test("分開列的廠商由設定決定，收款單別不受影響", async () => {
  const f = setup(); f.grant("FINANCE_PAYABLE", "FINANCE_RECONCILE");
  assert.deepEqual((await f.post("payables/separate", { supplierNos: ["S2", "S1", "S2"] })).data, ["S2", "S1"]);
  assert.deepEqual((await f.send("payables")).data.separate, ["S2", "S1"]);
  assert.equal((await f.send("document-kinds")).status, 200); assert.deepEqual((await f.send("document-kinds")).data.receipt, []);
  f.revoke("FINANCE_PAYABLE"); assert.equal((await f.post("payables/separate", { supplierNos: [] })).status, 403);
});

test("客戶簡稱開頭的 <歇業> 拆成標籤", () => {
  assert.deepEqual(api.splitCustomerNameTag("<歇業>國源堂中醫"), { tag: "歇業", rest: "國源堂中醫" });
  assert.deepEqual(api.splitCustomerNameTag("國源堂<中醫>"), { tag: null, rest: "國源堂<中醫>" });
  assert.deepEqual(api.splitCustomerNameTag("<歇業>"), { tag: null, rest: "<歇業>" });
});
