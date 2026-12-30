import { checkModuleAccess } from "../auth/app-access";
import { requireIdentity } from "../auth/guard";
import { FinanceError as SalesOrderError } from "../finance/input";
import { readOrderItems } from "../sales-order/order-items";
import { actOnOrder, batchAct, createOrder, editOrder, listOrders, orderCustomerInfo, readDesk, readingQuery, readOrder, searchOrderCustomers } from "../sales-order/orders";
import { readSettings, saveSettings } from "../sales-order/settings";
import { SALES_ORDER_MAX_LINES, type SalesOrderAccess } from "../../shared/sales-work-order";
import { expireStaleErpQueries } from "./erp-housekeeping";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { readJsonObject, RequestInputError } from "./request";
import { failure, success } from "./response";

const BASE = "/api/business/orders";

/** 銷售工單（使用者 2026-12-30）：工單頁要「銷售工單」權限，出貨作業與設定要「出貨作業」權限；不寫回 ERP。 */
export async function handleSalesOrderRoute(request: Request, env: IdentityRuntimeEnv, requestId: string): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== BASE && !url.pathname.startsWith(BASE + "/")) return null;
  const provider = identityClient(env), path = url.pathname.slice(BASE.length + 1), method = request.method, db = env.DB;
  if (!provider) return failure({ code: "IDENTITY_UNAVAILABLE", message: "身分服務無法使用" }, requestId, 503);
  const gate = await requireIdentity(provider, request);
  if (!gate.ok) return failure({ code: gate.code, message: "請重新登入" }, requestId, gate.status);
  const [orders, shipping] = await Promise.all([checkModuleAccess(db, gate.principal, "ORDERS"), checkModuleAccess(db, gate.principal, "ORDERS_SHIPPING")]);
  const denied = () => failure({ code: "ACCESS_DENIED", message: "沒有這個銷售工單功能的權限" }, requestId, 403);
  const unsupported = () => failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
  if (!orders.allowed) return denied();
  const who: SalesOrderAccess = { memberId: orders.member.id, admin: gate.principal.workspaceRole === "ADMIN" || gate.principal.workspaceRole === "SUPER_ADMIN", orders: true, shipping: shipping.allowed };
  const now = new Date().toISOString(), ctx = { who, now, requestId };
  try {
    if (path === "") {
      if (method === "GET") return success(await listOrders(db, who, url.searchParams, now), requestId);
      if (method !== "POST") return unsupported();
      return success(await readOrder(db, await createOrder(db, await readJsonObject(request, 64 * 1024), ctx), who, now), requestId, { status: 201 });
    }
    if (path === "customers") return method === "GET" ? success(await searchOrderCustomers(db, url.searchParams.get("q") ?? "", now), requestId) : unsupported();
    if (path === "customer-info") return method === "GET" ? success(await orderCustomerInfo(db, Number(url.searchParams.get("id")), who), requestId) : unsupported();
    if (path === "item-info") {
      if (method !== "GET") return unsupported();
      const codes = url.searchParams.getAll("itemNo").filter(code => code && code.length <= 40).slice(0, SALES_ORDER_MAX_LINES);
      return success(codes.length ? [...(await readOrderItems(db, codes)).values()] : [], requestId);
    }
    if (path === "desk" || path === "batch" || path === "settings") {
      if (!who.shipping) return denied();
      if (path === "desk") return method === "GET" ? success(await readDesk(db, now), requestId) : unsupported();
      if (path === "batch") return method === "POST" ? success(await batchAct(db, await readJsonObject(request, 16 * 1024), ctx), requestId) : unsupported();
      if (method === "PUT") return success(await saveSettings(db, await readJsonObject(request, 8192), { actor: who.memberId, now, requestId }), requestId);
      return method === "GET" ? success(await readSettings(db), requestId) : unsupported();
    }
    const match = /^(\d{1,15})(\/actions)?$/.exec(path);
    if (!match) return failure({ code: "NOT_FOUND", message: "找不到資料" }, requestId, 404);
    const id = Number(match[1]);
    if (match[2]) {
      if (method !== "POST") return unsupported();
      await actOnOrder(db, id, await readJsonObject(request, 16 * 1024), ctx);
    } else if (method === "PATCH") await editOrder(db, id, await readJsonObject(request, 64 * 1024), ctx);
    else if (method !== "GET") return unsupported();
    else {
      // 正在等 ERP 的那一筆：公司電腦沒連線或逾時就當場結束，不用等每 5 分鐘的排程。
      const reading = await readingQuery(db, id);
      if (reading) await expireStaleErpQueries(db, Date.parse(now), reading);
    }
    return success(await readOrder(db, id, who, now), requestId);
  } catch (error) {
    if (error instanceof SalesOrderError) return failure({ code: error.code, message: error.message }, requestId, error.status);
    if (error instanceof RequestInputError) return failure({ code: "VALIDATION_FAILED", message: "傳送的內容不正確" }, requestId, 400);
    throw error;
  }
}
