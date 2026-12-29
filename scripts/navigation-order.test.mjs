import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const vite = await createServer({ appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
test.after(() => vite.close());
const { handleNavigationOrderRoute } = await vite.ssrLoadModule("/worker/http/navigation-order-routes.ts");
const { orderNavigation } = await vite.ssrLoadModule("/src/runtime/navigation/navigation-order.ts");
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE app_members(id INTEGER PRIMARY KEY AUTOINCREMENT, identity_employee_id TEXT UNIQUE NOT NULL, employee_no TEXT, display_name TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT)");
  db.exec(read("migrations/0132_member_navigation_orders.sql"));
  const DB = { prepare(sql) { let values = [];
    const bound = () => { const used = new Set([...sql.matchAll(/\?(\d+)/g)].map(m => m[1])); return used.size ? values.slice(0, Math.max(...[...used].map(Number))) : values; };
    return { bind(...v) { values = v; return this; }, async first() { return db.prepare(sql).get(...bound()) ?? null; }, async all() { return { results: db.prepare(sql).all(...bound()) }; }, async run() { const r = db.prepare(sql).run(...bound()); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; } }; } };
  let who = "e1", status = 200;
  const env = { DB, IDENTITY_APPLICATION_ID: "CYWEB", IDENTITY_WORKSPACE_ID: "synthetic-workspace", IDENTITY: { async fetch() {
    return Response.json({ principal: { workspaceId: "synthetic-workspace", employeeId: who, employeeNo: "3001", displayName: "示範", workspaceRole: "USER", isIdentityAdmin: false, emailVerified: true, isWorkspaceSuperAdmin: false, credentialVersion: 1, employeeRevision: 1 }, session: { expiresAt: "2999-01-01T00:00:00Z" } }, { status });
  } } };
  const call = async (method, body, path = "/api/navigation-order") => {
    const response = await handleNavigationOrderRoute(new Request("https://web.example.test" + path, { method, headers: { cookie: "cyweb_identity_session=cyid_" + "c".repeat(64), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), env, "r");
    return response && { status: response.status, ...(await response.json()) };
  };
  return { db, call, as: value => { who = value; }, session: value => { status = value; } };
}

test("each person keeps their own order; nobody else sees it", async () => {
  const f = fixture();
  const first = await f.call("GET"); assert.equal(first.status, 200, JSON.stringify(first)); assert.deepEqual(first.data.keys, []);
  assert.deepEqual((await f.call("PUT", { keys: ["store", "items"] })).data.keys, ["store", "items"]);
  await f.call("PUT", { keys: ["items", "store"] });
  assert.deepEqual((await f.call("GET")).data.keys, ["items", "store"]);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM member_navigation_orders").get().n, 1);
  f.as("e2");
  assert.deepEqual((await f.call("GET")).data.keys, []);
});
test("bad input and a missing session are refused and write nothing", async () => {
  const f = fixture();
  for (const keys of [undefined, "items", ["items", "items"], ["<b>"], [1], Array.from({ length: 41 }, (_, i) => "k" + i)])
    assert.equal((await f.call("PUT", { keys })).status, 400);
  f.session(401);
  assert.equal((await f.call("PUT", { keys: ["items"] })).status, 401);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM member_navigation_orders").get().n, 0);
  assert.equal(await f.call("GET", undefined, "/api/other"), null);
});
test("a module the saved order does not know goes last, in the default order", () => {
  const items = ["customers", "items", "store", "finance"].map(key => ({ key }));
  assert.deepEqual(orderNavigation(items, ["store", "gone", "customers"]).map(i => i.key), ["store", "customers", "items", "finance"]);
  assert.deepEqual(orderNavigation(items, []).map(i => i.key), items.map(i => i.key));
});
test("only 業務模組 is sortable, and the order is not read with the periodic permission refresh", () => {
  const app = read("src/App.tsx"), nav = read("src/ui/shell/SideNav.tsx");
  assert.equal(app.match(/sortable: true/g).length, 1);
  assert.match(app, /key: "business", label: "業務模組", sortable: true,/);
  assert.match(nav, /addEventListener\("cy-nav-reorder", reorder\)/);
  assert.doesNotMatch(read("worker/auth/app-access.ts"), /member_navigation_orders/);
});
