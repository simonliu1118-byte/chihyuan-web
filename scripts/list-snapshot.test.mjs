// 完整清單（V0.34.41，使用者 2026-12-28）：商品、客戶的搜尋與篩選在畫面上做，只補讀有變動的列。全部為合成資料。
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";
const load = async contents => { const out = await build({ stdin: { contents, resolveDir: process.cwd() }, bundle: true, write: false, platform: "node", format: "esm" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")); };
const code = await load(`export * from "./shared/item-list"; export * from "./shared/customer-list"; export * from "./shared/item-name-tag"; export * from "./shared/list-snapshot";
  export {ItemRepository} from "./worker/item/item-repository"; export {CustomerRepository} from "./worker/customer/customer-repository";
  export {BusinessLookupService} from "./worker/reference/business-lookup-service";
  export {itemMasterStatements} from "./worker/item/item-erp-sync"; export {handleBusinessApiRoute} from "./worker/http/business-api-routes";`);
const OLD = "2026-01-01T00:00:00.000Z", auth = { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64), "content-type": "application/json" };

function setup(role) {
  const f = botCenterFixture(role);
  const api = async (path, method = "GET", body) => {
    const response = await code.handleBusinessApiRoute(new Request("https://fixture.invalid/api/business/" + path, { method, headers: auth, body: body && JSON.stringify(body) }), f.env, "list-test");
    return { status: response.status, ...(await response.json()) };
  };
  const ok = async (...args) => { const r = await api(...args); assert.ok(r.ok, JSON.stringify(r)); return r.data; };
  const kinds = { items: [code.itemListRow, code.compareItems], customers: [code.customerListRow, code.compareCustomers] };
  /** 一個打開頁面的人：open 拿整份，check 只補讀變動。 */
  const viewer = kind => {
    const [parse, compare] = kinds[kind], rows = new Map(); let at;
    const take = list => list.map(parse).forEach(row => rows.set(row.id, row));
    return { async open() { const head = await ok(kind + "/list"); for (let n = 0; n < head.parts; n++) take(await ok(`${kind}/list/parts/${n}?version=${head.version}`)); take(head.changes); at = head.at; return this; },
      async check() { const head = await ok(`${kind}/list?since=${at}`); take(head.changes); at = head.at; return head.changes.length; },
      rows: () => [...rows.values()].sort(compare) };
  };
  const age = kind => f.sql.exec(`UPDATE list_snapshots SET built_at='2026-06-01T00:00:00.000Z' WHERE kind='${kind}'`);
  return { ...f, api, ok, viewer, age };
}
const random = seed => n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
async function everything(repository, query) {
  const ids = []; let cursor;
  do { const page = await repository.search({ ...query, limit: 100, cursor }); ids.push(...page.items.map(row => row.id)); cursor = page.nextCursor ?? undefined; } while (cursor);
  return ids;
}

function seedItems(f, count = 1800) {
  const R = random(7), chars = [..."醫療針灸針具可調式護膝枕頭手套ㄇ字枕ＡＢａｂABabÉé%_"], text = n => Array.from({ length: n }, () => chars[R(chars.length)]).join("");
  const add = f.sql.prepare("INSERT INTO items(item_no,name,base_unit,spec,erp_barcode,erp_category_code,erp_category_name,erp_missing_since,is_active,planned_item_no,erp_synced_at,created_at,updated_at) VALUES(?,?,'個',?,?,?,?,?,?,?,?,?,?)");
  const rows = [], tags = ["<停售>", "<缺貨>", "<沒確認過>", "<輔行訣五臟用藥法要>", "<沒有結尾", ""];
  f.sql.exec("BEGIN");
  for (let i = 1; i <= count; i++) {
    const row = { no: (R(40) ? "ABCDabk"[R(7)] : "Zz"[R(2)]) + String(i).padStart(5, "0") + (R(9) ? "" : "-x"), name: (R(4) ? "" : tags[R(6)]) + text(6 + R(12)), spec: R(3) ? text(1 + R(8)) : null,
      barcode: R(2) ? "471" + R(1e9) : null, category: R(20) ? "C" + R(12) : null, deleted: !R(25), planned: R(150) ? null : "N" + i };
    rows.push(row);
    add.run(row.no, row.name, row.spec, row.barcode, row.category, row.category && "分類" + row.category, row.deleted ? OLD : null, row.deleted ? 0 : 1, row.planned, OLD, OLD, OLD);
  }
  f.sql.exec("INSERT INTO item_number_history(item_id,item_no,valid_from,is_searchable,created_at) SELECT id,'舊號'||id,'2025-01-01',id/30%2,'2026-01-01' FROM items WHERE id%30=0; COMMIT");
  return rows;
}
const tagMap = f => Object.fromEntries(f.sql.prepare("SELECT tag,kind FROM item_name_tags WHERE status='confirmed' AND kind<>'notTag'").all().map(row => [row.tag, row.kind]));

test("商品：畫面上的搜尋與篩選和原本的資料庫查詢逐一相同，篩選選項也相同", async () => {
  const f = setup(), R = random(11);
  try {
    const source = seedItems(f), rows = (await f.viewer("items").open()).rows(), tags = tagMap(f), repository = new code.ItemRepository(f.env.DB);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM list_snapshots WHERE kind='items'").get().n, 2, "分成兩段");
    let found = 0;
    for (let i = 0; i < 400; i++) {
      const query = {};
      if (R(5)) {
        const item = source[R(source.length)], text = [item.no, item.name, item.spec, item.barcode, "分類C" + R(12), "舊號" + 30 * (1 + R(50)), "%", "_", "É", "é", "Ａ", "ㄇ", "ㄇ字枕"][R(13)] ?? item.name;
        const from = R(Math.max(1, text.length - 1)); query.q = text.slice(from, from + 1 + R(4)); if (R(2)) query.q = query.q.toUpperCase(); if (!query.q.trim()) delete query.q;
      }
      if (!R(3)) query.erpCategories = ["C" + R(12), "C" + R(12)];
      if (!R(3)) query.nameTags = [[""], [code.ITEM_ERP_DELETED], ["停售"], ["停售", ""], ["缺貨", code.ITEM_ERP_DELETED], ["", code.ITEM_ERP_DELETED]][R(6)];
      const expected = await everything(repository, query);
      const actual = code.filterItems(rows, { q: query.q ?? "", erpCategories: query.erpCategories ?? [], nameTags: query.nameTags ?? [], tags }).map(row => row.id);
      assert.deepEqual(actual, expected, JSON.stringify(query)); if (expected.length) found++;
    }
    for (const q of ["舊號", "N1"]) {
      assert.deepEqual(await everything(repository, { q }), [], "舊品號與預定品號暫時不可搜尋：" + q);
      assert.deepEqual(code.filterItems(rows, { q, erpCategories: [], nameTags: [], tags }), []);
    }
    assert.ok(found > 250, "大部分條件有結果：" + found);
    const lookups = new code.BusinessLookupService(f.env.DB), full = await lookups.itemLookups({}), light = await lookups.itemLookups({}, false), options = code.itemListOptions(rows, tags);
    assert.deepEqual(options.erpCategories, full.erpCategories.map(row => ({ ...row }))); assert.deepEqual(options.nameTagsInUse.sort(), [...full.nameTagsInUse].sort());
    assert.deepEqual([light.erpCategories, light.nameTagsInUse], [[], []]);
    assert.ok((await f.ok("items/lookups?listOptions=0")).nameTags["停售"]);
  } finally { f.sql.close(); }
});

function seedCustomers(f, count = 700) {
  const id = table => f.sql.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map(row => row.id);
  f.sql.exec(`INSERT INTO customer_categories(code,name,sort_order,is_active,updated_at) VALUES('T1','測試一',91,1,'${OLD}'),('T2','測試二',92,1,'${OLD}')`);
  const lists = { region: id("regions"), category: id("customer_categories"), status: id("customer_statuses") }, R = random(5), pick = list => R(12) ? list[R(list.length)] : null;
  const add = f.sql.prepare("INSERT INTO customers(customer_no,short_name,full_name,tax_id,region_id,customer_category_id,customer_status_id,owner_employee_id,erp_synced_at,erp_missing_since,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
  f.sql.exec("BEGIN");
  for (let i = 1; i <= count; i++) add.run(i % 40 ? "AbHk"[i % 4] + String((i * 7919) % 100000).padStart(5, "0") : null, "示範ㄇ字" + i + "Abc", R(4) ? "股份%_有限公司" + i : null, R(3) ? String(i * 81919).padStart(8, "0").slice(0, 8) : null,
    pick(lists.region), pick(lists.category), pick(lists.status), R(3) ? null : 1, R(5) ? OLD : null, i % 30 ? null : OLD, OLD, OLD);
  f.sql.exec("COMMIT");
  return lists;
}

test("客戶：畫面上的搜尋與篩選和原本的資料庫查詢逐一相同（含沒有代號、ERP 已刪除、排序）", async () => {
  const f = setup(), R = random(3);
  try {
    const lists = seedCustomers(f), rows = (await f.viewer("customers").open()).rows(), repository = new code.CustomerRepository(f.env.DB);
    let found = 0; const some = list => [list[R(list.length)], list[R(list.length)]];
    for (let i = 0; i < 300; i++) {
      const q = R(3) ? ["A", "h0", "12", "ㄇ", "ㄇ字1", "ABC", "%", "_", "公司6", "819", "b", "找不到"][R(12)] : undefined;
      const query = { q, regionId: R(4) ? undefined : some(lists.region), customerCategoryId: R(4) ? undefined : some(lists.category), customerStatusId: R(3) ? undefined : some(lists.status),
        ownerEmployeeId: R(5) ? undefined : 1, erpDeleted: !R(5) || undefined, hasCode: [undefined, undefined, "yes", "no"][R(4)] };
      const expected = await everything(repository, query);
      const actual = code.filterCustomers(rows, { q: q ?? "", regionIds: query.regionId ?? [], categoryIds: query.customerCategoryId ?? [], statusIds: query.customerStatusId ?? [],
        ownerIds: query.ownerEmployeeId ? [1] : [], erpDeleted: Boolean(query.erpDeleted), hasCode: query.hasCode ?? "all" }).map(row => row.id);
      assert.deepEqual(actual, expected, JSON.stringify(query)); if (expected.length) found++;
    }
    assert.ok(found > 180, "大部分條件有結果：" + found);
    // 伺服器搜尋（拿不到完整清單時的備援）轉成的列，畫面用到的內容相同。
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const summary of (await repository.search({ limit: 100 })).items) assert.deepEqual(code.customerRowFromSummary(summary), byId.get(summary.id));
  } finally { f.sql.close(); }
});

test("網站新增的客戶：已開著頁面的另一個人下次檢查就看到；沒有代號排最後、新的在前；改名與狀態也補讀", async () => {
  const f = setup();
  try {
    const lists = seedCustomers(f, 60), first = await f.viewer("customers").open(), second = await f.viewer("customers").open();
    const profile = { shortName: "網站新客戶", fullName: "網站新客戶有限公司", customerNo: null, taxId: null, customerCategoryId: lists.category[0], regionId: lists.region[0], customerStatusId: lists.status[0],
      ownerDepartmentId: null, ownerEmployeeId: null, paymentTerms: null, invoiceType: null, phones: [], contacts: [], addresses: [], notes: [], profileNotes: [], prospectItems: [] };
    const created = await f.ok("customers", "POST", profile);
    assert.equal(await second.check(), 1);
    const noCode = second.rows().filter(row => row.customerNo === null);
    assert.equal(second.rows().at(-noCode.length).id, created.id, "沒有代號的排最後，新的在前");
    assert.ok((await f.viewer("customers").open()).rows().some(row => row.id === created.id), "之後才打開的人也看得到");
    const updated = await f.ok("customers/" + created.id, "PATCH", { ...profile, shortName: "改過名稱", customerStatusId: lists.status[1], expectedRevision: created.revision });
    await f.ok(`customers/${created.id}/number`, "POST", { newCustomerNo: "W0001", expectedRevision: updated.revision, changeReason: "測試" });
    await second.check(); await first.check();
    for (const viewer of [first, second]) { const row = viewer.rows().find(item => item.id === created.id); assert.deepEqual([row.customerNo, row.shortName, row.statusId], ["W0001", "改過名稱", lists.status[1]]); }
  } finally { f.sql.close(); }
});

test("拜訪、報價、常用商品不在清單裡：新增修改刪除後直接讀得到最新，清單不變", async () => {
  const f = setup();
  try {
    seedCustomers(f, 20); seedItems(f, 5);
    const viewer = await f.viewer("customers").open(), before = JSON.stringify(viewer.rows()), id = viewer.rows()[0].id, path = `customers/${id}/visits`;
    const visit = { visitDate: "2026-12-28", contactId: null, personSnapshot: null, subject: "測試拜訪", content: "內容" };
    const saved = await f.ok(path, "POST", visit);
    assert.equal((await f.ok(path)).items[0].subject, "測試拜訪");
    const changed = await f.ok(`${path}/${saved.id}`, "PATCH", { ...visit, subject: "改過的拜訪", expectedRevision: saved.revision });
    assert.equal((await f.ok(path)).items[0].subject, "改過的拜訪");
    await f.ok(`customers/${id}/frequent-items`, "POST", { itemId: null, customItemName: "常用品項", customCategoryName: null, sortOrder: 0 });
    assert.equal((await f.ok(`customers/${id}/frequent-items`)).items.length, 1);
    const itemId = f.sql.prepare("SELECT id FROM items WHERE is_active=1 LIMIT 1").get().id;
    await f.ok(`customers/${id}/quotes`, "POST", { itemId, quoteDate: "2026-12-28", employeeId: 1, priceBreaks: [{ quantity: "1", unit: "個", unitPrice: "80", note: null, sortOrder: 0 }] });
    assert.equal((await f.ok(`customers/${id}/quotes`)).items.length, 1);
    await f.ok(`${path}/${saved.id}`, "DELETE", { expectedRevision: changed.revision });
    assert.equal((await f.ok(path)).items.length, 0);
    await viewer.check(); assert.equal(JSON.stringify(viewer.rows()), before);
    assert.doesNotMatch(f.sql.prepare("SELECT group_concat(body) b FROM list_snapshots").get().b, /拜訪|常用品項|2026-12-28/);
  } finally { f.sql.close(); }
});

test("商品：網站改價格、備註不必補讀；ERP 更新、刪除會補讀", async () => {
  const f = setup();
  try {
    seedItems(f, 50);
    const viewer = await f.viewer("items").open(), row = viewer.rows().find(item => !item.deleted);
    const detail = await f.ok("items/" + row.id);
    await f.ok("items/" + row.id, "PATCH", { expectedRevision: detail.revision, clinicPrice: "88", notes: "改備註" });
    assert.equal(await viewer.check(), 0);
    const now = new Date().toISOString();
    f.sql.prepare("UPDATE items SET name='立即更新後的名稱',erp_synced_at=?,updated_at=? WHERE id=?").run(now, now, row.id);
    assert.equal(await viewer.check(), 1); assert.equal(viewer.rows().find(item => item.id === row.id).name, "立即更新後的名稱");
  } finally { f.sql.close(); }
});

test("清單只在需要時重做：第一次、變動超過 200 筆；剛做好不重做；拿舊版本的段會被擋下", async () => {
  const f = setup();
  try {
    seedCustomers(f, 500);
    const builds = () => f.queries.filter(query => query.includes("INSERT INTO list_snapshots")).length;
    await f.viewer("customers").open(); await f.viewer("customers").open(); assert.equal(builds(), 1);
    const now = new Date().toISOString();
    f.sql.prepare("UPDATE customers SET updated_at=? WHERE id<=150").run(now); f.age("customers");
    const old = (await f.ok("customers/list")).version; assert.equal(builds(), 1, "150 筆只補讀");
    f.sql.prepare("UPDATE customers SET short_name='大量變動',updated_at=? WHERE id<=300").run(now);
    const viewer = await f.viewer("customers").open(); assert.equal(builds(), 2, "300 筆重做");
    assert.equal(viewer.rows().filter(row => row.shortName === "大量變動").length, 300);
    await f.viewer("customers").open(); assert.equal(builds(), 2, "剛做好就不再重做");
    assert.equal((await f.api("customers/list/parts/0?version=" + old)).error.code, "LIST_VERSION_CHANGED");
    // 寫入時間在存進資料庫之前就決定：時間略早於上次檢查的列也補得到。
    f.sql.prepare("UPDATE customers SET short_name='晚一點才存進去',updated_at=? WHERE id=400").run(new Date(Date.now() - 60000).toISOString());
    await viewer.check(); assert.equal(viewer.rows().find(row => row.id === 400).shortName, "晚一點才存進去");
    for (const bad of ["x", "2026-12-28", "2026-99-99T00:00:00.000Z"]) assert.equal((await f.api("customers/list?since=" + bad)).status, 422, bad);
  } finally { f.sql.close(); }
});

test("清單內容沒有成本、價格、電話、地址；沒有模組權限拿不到", async () => {
  const f = setup();
  try {
    seedCustomers(f, 3); seedItems(f, 3);
    f.sql.exec("UPDATE items SET cost=1234567,store_price=7654321,clinic_price=2345678,notes='祕密備註'; INSERT INTO customer_phones(customer_id,kind,phone_number,sort_order,created_at,updated_at) SELECT id,'PHONE','07-9998877',1,'x','x' FROM customers");
    await f.viewer("items").open(); await f.viewer("customers").open();
    assert.doesNotMatch(f.sql.prepare("SELECT group_concat(body) b FROM list_snapshots").get().b, /1234567|7654321|2345678|祕密備註|9998877/);
  } finally { f.sql.close(); }
  const user = setup("USER");
  try { for (const kind of ["items", "customers"]) for (const path of ["/list", "/list/parts/0"]) assert.equal((await user.api(kind + path)).status, 403, kind + path);
    // 叫貨打品名要選得到商品：有叫貨權限只多了讀清單，其他商品功能與客戶清單照樣拿不到。
    user.sql.exec("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ORDERING',1,'x',1)");
    assert.equal((await user.api("items/list")).status, 200);
    assert.equal((await user.api("items/list", "POST", {})).status, 403);
    for (const path of ["items/1", "items?q=a", "customers/list"]) assert.equal((await user.api(path)).status, 403, path); } finally { user.sql.close(); }
});

test("分頁裡的清單：同時檢查會合併；進行中又存檔會再讀一次；登出後不留資料", async t => {
  const f = setup();
  try {
    seedCustomers(f, 30);
    const paths = []; let gate = null;
    t.mock.method(globalThis, "fetch", async (path, init) => { paths.push(String(path)); const response = await code.handleBusinessApiRoute(new Request("https://fixture.invalid" + path, { ...init, credentials: undefined, headers: auth }), f.env, "store"); if (gate) await gate; return response; });
    const { customerListStore: store, clearListSnapshots } = await load(`export * from "./src/runtime/lists/list-snapshot";`);
    assert.equal(store.current(), null);
    const [a, b] = await Promise.all([store.refresh(), store.refresh()]); assert.equal(a, b, "沒有變動時是同一份");
    let told = 0; store.subscribe(() => told++);
    let release; gate = new Promise(resolve => { release = resolve; }); paths.length = 0;
    const before = store.refresh(); await new Promise(resolve => setTimeout(resolve, 20));
    f.sql.prepare("UPDATE customers SET short_name='剛存檔',updated_at=? WHERE id=1").run(new Date().toISOString());
    const after = Promise.all([store.refresh(), store.refresh(), store.refresh()]); gate = null; release();
    assert.ok(!(await before).some(row => row.shortName === "剛存檔")); assert.ok((await after).every(rows => rows.some(row => row.shortName === "剛存檔")));
    assert.equal(paths.length, 2, "三次合併成一次"); assert.equal(told, 1);
    clearListSnapshots(); assert.equal(store.current(), null);
  } finally { f.sql.close(); }
});

test("網路卡住沒有回應：逾時後當作失敗，下一次檢查照常", async t => {
  const f = setup();
  try {
    seedCustomers(f, 10);
    let stuck = false;
    t.mock.method(AbortSignal, "timeout", () => { const c = new AbortController(); if (stuck) setTimeout(() => c.abort(new DOMException("逾時", "TimeoutError")), 30); return c.signal; });
    t.mock.method(globalThis, "fetch", (path, init) => stuck
      ? new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)))
      : code.handleBusinessApiRoute(new Request("https://fixture.invalid" + path, { headers: auth }), f.env, "store"));
    const { customerListStore: store } = await load(`export * from "./src/runtime/lists/list-snapshot";`);
    await store.refresh(); stuck = true;
    const first = store.refresh(), queued = store.refresh();
    await assert.rejects(first, { code: "NETWORK_ERROR" }); stuck = false;
    f.sql.prepare("UPDATE customers SET short_name='恢復後看得到',updated_at=? WHERE id=1").run(new Date().toISOString());
    await queued.catch(() => undefined);
    assert.ok((await store.refresh()).some(row => row.shortName === "恢復後看得到"));
  } finally { f.sql.close(); }
});
