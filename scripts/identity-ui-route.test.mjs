import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

async function compile(path) {
  const result = await build({ entryPoints: [path], bundle: true, write: false, platform: "node", format: "esm", target: "node24" });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
}
const { handleIdentityUiRoute, ACCOUNT_MENU_PUBLIC_PATH, SIDE_NAV_PUBLIC_PATH, THEME_SWITCH_PUBLIC_PATH } = await compile("worker/http/identity-ui-routes.ts");

const SOURCE = "export const marker = 'cy-account-menu';\n";
function makeEnv(respond) {
  const calls = [];
  return { calls, IDENTITY: { async fetch(req) { calls.push({ url: req.url, method: req.method, headers: Object.fromEntries(req.headers) }); return respond(req); } } };
}
const okProvider = () => new Response(SOURCE, { status: 200, headers: {
  "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300", etag: '"v1abc"',
  "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin", "set-cookie": "leak=1", "x-internal-host": "cyid.workers.dev" } });
const call = (env, init = {}, path = ACCOUNT_MENU_PUBLIC_PATH) => handleIdentityUiRoute(new Request("https://web.test" + path, init), env, new URL("https://web.test" + path));

test("only the public path is handled", async () => {
  assert.equal(ACCOUNT_MENU_PUBLIC_PATH, "/_cyid/ui/account-menu/v1.js");
  assert.equal(await call(makeEnv(okProvider), {}, "/_cyid/ui/account-menu/v2.js"), null);
  assert.equal(await call(makeEnv(okProvider), {}, "/api/health"), null);
});

test("GET forwards to the provider path through the IDENTITY binding and returns only the allowed headers", async () => {
  const env = makeEnv(okProvider);
  const response = await call(env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), SOURCE);
  assert.equal(env.calls.length, 1);
  assert.equal(new URL(env.calls[0].url).pathname, "/ui/account-menu/v1.js");
  assert.equal(env.calls[0].method, "GET");
  assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "public, max-age=300");
  assert.equal(response.headers.get("etag"), '"v1abc"');
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  for (const name of ["set-cookie", "access-control-allow-origin", "cross-origin-resource-policy", "x-internal-host"]) assert.equal(response.headers.get(name), null, name);
});

test("needs no login and never forwards cookies, Authorization or session headers; forwards only If-None-Match", async () => {
  const env = makeEnv(okProvider);
  await call(env, { headers: { cookie: "cyweb_identity_session=cyid_" + "a".repeat(64), authorization: "Bearer x", "x-session-token": "t", "x-identity-application": "CYWEB", "cf-connecting-ip": "1.2.3.4", "if-none-match": '"v1abc"' } });
  assert.deepEqual(Object.keys(env.calls[0].headers).sort(), ["if-none-match"]);
  assert.equal(env.calls[0].headers["if-none-match"], '"v1abc"');
  const anonymous = makeEnv(okProvider);
  await call(anonymous);
  assert.deepEqual(anonymous.calls[0].headers, {});
});

test("304 passes through without a body", async () => {
  const env = makeEnv(() => new Response(null, { status: 304, headers: { etag: '"v1abc"', "cache-control": "public, max-age=300", "set-cookie": "x=1" } }));
  const response = await call(env, { headers: { "if-none-match": '"v1abc"' } });
  assert.equal(response.status, 304);
  assert.equal(await response.text(), "");
  assert.equal(response.headers.get("etag"), '"v1abc"');
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("HEAD returns headers only", async () => {
  const response = await call(makeEnv(okProvider), { method: "HEAD" });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
  assert.equal(response.headers.get("etag"), '"v1abc"');
});

test("provider failure, error status, throw, timeout and a missing binding all answer 502 without leaking details", async () => {
  for (const respond of [() => new Response("boom cyid.workers.dev", { status: 500 }), () => new Response("nope", { status: 404 }), () => { throw new Error("cyid.workers.dev down"); }]) {
    const response = await call(makeEnv(respond));
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /cyid|workers\.dev/i);
  }
  assert.equal((await call({})).status, 502);
});

test("a hung provider answers 502 within the deadline", async () => {
  const started = Date.now();
  const response = await call(makeEnv(req => new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(new Error("aborted"))))));
  assert.equal(response.status, 502);
  assert.ok(Date.now() - started < 5000);
});

test("other methods are refused", async () => {
  const response = await call(makeEnv(okProvider), { method: "POST", body: "x" });
  assert.equal(response.status, 405);
});

import { readFileSync } from "node:fs";
test("worker routes the component before any login-gated handler; the page loads it from the same origin only", () => {
  const index = readFileSync("worker/index.ts", "utf8");
  const ui = index.indexOf("handleIdentityUiRoute(request, env, url)");
  assert.ok(ui > 0);
  for (const gated of ["handleSsoRoute(request", "handleAuthRoute(request", "handleHrRoute(request", "handleBusinessApiRoute(request"]) assert.ok(index.indexOf(gated) > ui, gated);
  const html = readFileSync("index.html", "utf8");
  // Loaded at runtime by the wrapper (dynamic import, @vite-ignore) — never a static <script> the bundler would try to resolve.
  assert.doesNotMatch(html, /_cyid\/ui\/account-menu/);
  const menu = readFileSync("src/ui/shell/AccountMenu.tsx", "utf8");
  assert.match(menu, /const ACCOUNT_MENU_MODULE = "\/_cyid\/ui\/account-menu\/v1\.js";/);
  assert.match(menu, /import\(\/\* @vite-ignore \*\/ ACCOUNT_MENU_MODULE\)/);
  assert.doesNotMatch(html + readFileSync("src/ui/shell/AccountMenu.tsx", "utf8"), /workers\.dev|https?:\/\/[^"' ]*cyid/i);
});

test("V0.34.9: items are set after the element is defined (a property set before upgrade would hide the setter)", () => {
  const menu = readFileSync("src/ui/shell/AccountMenu.tsx", "utf8");
  assert.match(menu, /customElements\.whenDefined\("cy-account-menu"\)\.then\(/);
  assert.match(menu, /hasOwnProperty\.call\(element, "items"\)\) delete/);
});

test("V0.34.27: the shared left navigation is forwarded the same way and bound by one thin wrapper", async () => {
  assert.equal(SIDE_NAV_PUBLIC_PATH, "/_cyid/ui/side-nav/v1.js");
  const env = makeEnv(okProvider);
  const response = await call(env, { headers: { cookie: "a=b", authorization: "Bearer x" } }, SIDE_NAV_PUBLIC_PATH);
  assert.equal(response.status, 200);
  assert.equal(new URL(env.calls[0].url).pathname, "/ui/side-nav/v1.js");
  assert.deepEqual(env.calls[0].headers, {});
  assert.equal(await call(makeEnv(okProvider), {}, "/_cyid/ui/side-nav/v2.js"), null);
  const themeEnv = makeEnv(okProvider);
  assert.equal((await call(themeEnv, {}, THEME_SWITCH_PUBLIC_PATH)).status, 200);
  assert.equal(new URL(themeEnv.calls[0].url).pathname, "/ui/theme-switch/v1.js");
  const nav = readFileSync("src/ui/shell/SideNav.tsx", "utf8");
  assert.match(nav, /const SIDE_NAV_MODULE = "\/_cyid\/ui\/side-nav\/v1\.js";/);
  assert.match(nav, /import\(\/\* @vite-ignore \*\/ SIDE_NAV_MODULE\)/);
  assert.doesNotMatch(nav, /workers\.dev|https?:\/\//);
  // The look lives in the component: no local copy of the navigation styles.
  assert.doesNotMatch(readFileSync("src/app.css", "utf8"), /\.cy-shell-(nav|drawer|brand|menu-toggle)/);
});
