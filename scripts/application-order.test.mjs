import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";
const load = async entry => { const out = await build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "esm" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")); };
const { handleApplicationOrderRoute } = await load("worker/http/application-order-routes.ts");
const { handleSsoRoute } = await load("worker/http/sso-routes.ts");
const { sortByApplicationOrder, orderRegisteredApplications, moveApplication, validApplicationOrder } = await load("shared/application-order.ts");
const { webApplicationNavigation } = await load("src/runtime/navigation/web-app-navigation.ts");

const cookie = "cyweb_identity_session=cyid_" + "a".repeat(64);
const put = (f, order, role) => handleApplicationOrderRoute(new Request("https://acceptance.test/api/identity/admin/application-order", { method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ order }) }), f.env, "req-1");
const get = f => handleApplicationOrderRoute(new Request("https://acceptance.test/api/identity/admin/application-order", { headers: { cookie } }), f.env, "req-2");
const saved = f => f.sql.prepare("SELECT application_id FROM application_display_order ORDER BY position").all().map(r => r.application_id);

test("only the Super Admin reads or saves the order; the server refuses everyone else", async () => {
  for (const role of ["ADMIN", "USER"]) {
    const f = botCenterFixture(role);
    assert.equal((await put(f, ["ALPHA"])).status, 403);
    assert.equal((await get(f)).status, 403);
    assert.deepEqual(saved(f), []);
  }
  const f = botCenterFixture("SUPER_ADMIN");
  const response = await put(f, ["BETA", "ALPHA"]);
  assert.equal(response.status, 200);
  assert.deepEqual(saved(f), ["BETA", "ALPHA"]);
  assert.deepEqual((await (await get(f)).json()).data.order, ["BETA", "ALPHA"]);
});

test("a save replaces the list, writes one audit event with before and after, and an unchanged save writes none", async () => {
  const f = botCenterFixture("SUPER_ADMIN");
  await put(f, ["BETA", "ALPHA"]);
  await put(f, ["ALPHA", "GAMMA"]);
  await put(f, ["ALPHA", "GAMMA"]);
  assert.deepEqual(saved(f), ["ALPHA", "GAMMA"]);
  const audits = f.sql.prepare("SELECT action,before_json,after_json FROM audit_events WHERE entity_type='application_order' ORDER BY id").all();
  assert.equal(audits.length, 2);
  assert.equal(audits[1].action, "application_order.updated");
  assert.deepEqual(JSON.parse(audits[1].before_json), { order: ["BETA", "ALPHA"] });
  assert.deepEqual(JSON.parse(audits[1].after_json), { order: ["ALPHA", "GAMMA"] });
});

test("invalid orders are refused: duplicates, bad ids, non-arrays and the core App", async () => {
  const f = botCenterFixture("SUPER_ADMIN");
  for (const bad of [["ALPHA", "ALPHA"], ["a"], ["bad id"], "ALPHA", null, ["APP_TEST"], Array.from({ length: 101 }, (_, i) => "APP" + i)]) {
    assert.equal((await put(f, bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  }
  assert.deepEqual(saved(f), []);
  assert.equal(validApplicationOrder(["AB", "CD"]), true);
});

test("sort: saved order first, then unknown Apps alphabetically", () => {
  const apps = ["ZED", "MID", "ALP", "NEW"].map(id => ({ applicationId: id, name: id }));
  assert.deepEqual(sortByApplicationOrder(apps, ["MID", "GONE", "ZED"]).map(a => a.applicationId), ["MID", "ZED", "ALP", "NEW"]);
  assert.deepEqual(sortByApplicationOrder(apps, []).map(a => a.applicationId), ["ALP", "MID", "NEW", "ZED"]);
});

test("table order: core first, ordered web Apps, then non-web Apps alphabetically and not draggable", () => {
  const app = (id, o = {}) => ({ applicationId: id, name: id, core: false, web: true, ...o });
  const rows = orderRegisteredApplications([app("INVOICE", { web: false }), app("B"), app("CORE", { core: true, web: false }), app("A"), app("NOURL", { web: false }), app("C")], ["C", "A"]);
  assert.deepEqual(rows.map(r => r.app.applicationId), ["CORE", "C", "A", "B", "INVOICE", "NOURL"]);
  assert.deepEqual(rows.map(r => r.draggable), [false, true, true, true, false, false]);
  assert.deepEqual(moveApplication(["A", "B", "C"], 0, 2), ["B", "C", "A"]);
  assert.deepEqual(moveApplication(["A", "B", "C"], 2, 5), ["A", "B", "C"]);
});

test("the sidebar list follows the saved order and keeps it", async () => {
  const f = botCenterFixture("SUPER_ADMIN");
  await put(f, ["ZED", "ALP"]);
  const list = ["ALP", "MID", "ZED", "NEW"].map(id => ({ applicationId: id, displayName: id, origin: `https://${id.toLowerCase()}.example.test` }));
  const env = { ...f.env, IDENTITY: { async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/v1/identity/sso/applications") return Response.json({ applications: list });
    return f.env.IDENTITY.fetch(req);
  } } };
  const response = await handleSsoRoute(new Request("https://web.test/api/sso/applications", { headers: { cookie, "sec-fetch-site": "same-origin" } }), env, "req-3");
  const apps = (await response.json()).data.applications;
  assert.deepEqual(apps.map(a => a.applicationId), ["ZED", "ALP", "MID", "NEW"]);
  assert.deepEqual(webApplicationNavigation(apps, [], {}).map(i => i.key), ["web-ZED", "web-ALP", "web-MID", "web-NEW"]);
});

test("UI wiring: drag handle only, and no handle on fixed rows", () => {
  const page = readFileSync("src/identity/SharedIdentityPage.tsx", "utf8");
  assert.match(page, /orderRegisteredApplications\(/);
  assert.match(page, /draggable \? systemOrder\.handle\(/);
  assert.match(page, /grip:draggable\?systemOrder\.handle\(/);
  assert.match(page, /draggable \? systemOrder\.rowProps\(/);
  // 已有手把就不放上移／下移按鈕（使用者 2026-12-23）。
  assert.doesNotMatch(page, /上移|下移/);
  const hook = readFileSync("src/ui/actions/useRowReorder.tsx", "utf8");
  assert.match(hook, /onPointerUp=/);
  assert.match(hook, /ArrowUp/);
  assert.match(page, /saveApplicationOrder\(next\)/);
  assert.match(page, /系統順序未能儲存/);
  assert.match(readFileSync("worker/index.ts", "utf8"), /handleApplicationOrderRoute/);
});
