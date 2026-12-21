import { fetchIdentityProvider } from "../identity/provider-transport";

/**
 * 共用帳號選單 `<cy-account-menu>`（CYID CONSUMER_INTEGRATION_STANDARD §22）。程式只有 CYID 一份；CY Web 同源轉送，
 * 瀏覽器不直接連 CYID。公開路由（不需登入），所以：
 *  - 用全新的 Request 轉送到 provider 的 `/ui/account-menu/v1.js`，只帶 `If-None-Match`；
 *    絕不轉送 Cookie、Authorization 或任何 Session／身分標頭。
 *  - 只回 Content-Type、Cache-Control、ETag（與 304）加 `X-Content-Type-Options: nosniff`，不外露 CYID 位址。
 *  - provider 失敗或逾時一律 502（頁面有「姓名＋登出」fallback）。
 */
export const ACCOUNT_MENU_PUBLIC_PATH = "/_cyid/ui/account-menu/v1.js";
const PROVIDER_PATH = "/ui/account-menu/v1.js";
const TIMEOUT_MS = 3000;

export interface IdentityUiEnv { IDENTITY?: Fetcher }

function bad(status: number, extra: Record<string, string> = {}): Response {
  return new Response(status === 502 ? "Bad Gateway" : "Method Not Allowed", {
    status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
  });
}

export async function handleIdentityUiRoute(request: Request, env: IdentityUiEnv, url: URL): Promise<Response | null> {
  if (url.pathname !== ACCOUNT_MENU_PUBLIC_PATH) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return bad(405, { allow: "GET, HEAD" });
  if (!env.IDENTITY || typeof env.IDENTITY.fetch !== "function") return bad(502);

  const headers = new Headers();
  const etag = request.headers.get("if-none-match");
  if (etag && etag.length <= 256) headers.set("if-none-match", etag);
  const response = await fetchIdentityProvider(env.IDENTITY, new Request("https://identity.internal" + PROVIDER_PATH, { method: "GET", headers }), TIMEOUT_MS);
  if (!response || (response.status !== 200 && response.status !== 304)) return bad(502);

  const out = new Headers({ "x-content-type-options": "nosniff" });
  out.set("cache-control", response.headers.get("cache-control") ?? "public, max-age=300");
  const tag = response.headers.get("etag");
  if (tag) out.set("etag", tag);
  if (response.status === 304) return new Response(null, { status: 304, headers: out });
  out.set("content-type", response.headers.get("content-type") ?? "text/javascript; charset=utf-8");
  return new Response(request.method === "HEAD" ? null : response.body, { status: 200, headers: out });
}
