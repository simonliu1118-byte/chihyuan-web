import { checkModuleAccess } from "../auth/app-access";
import { requireIdentity } from "../auth/guard";
import { FinanceError } from "../finance/input";
import { readDocumentKinds, saveDocumentKinds } from "../finance/document-kinds";
import { clearPayableMarks, markPayables, readPayables, readSeparateSuppliers, saveSeparateSuppliers } from "../finance/payables";
import { readFinanceSync, readReceivables, startFinanceRefresh } from "../finance/erp-snapshots";
import { actOnReceipt, createReceipt, editReceipt, listReceipts, optionalDay, readReceipt, readReceiptForm, receiptBills, receiptPhoto, searchBanks, searchBranches, searchCustomers, seenReceipt, type ReceiptViewer } from "../finance/receipts";
import { PAYABLE_AGENT_VERSION } from "../../shared/finance";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { readJsonObject, RequestInputError } from "./request";
import { failure, success } from "./response";

type Env = IdentityRuntimeEnv & { ITEM_FILES?: R2Bucket };
const BASE = "/api/business/finance/";

/** 財務（使用者 2026-12-29）：未收款、收款通知、應付帳款，每頁各自的權限；不寫回 ERP。 */
export async function handleFinanceRoute(request: Request, env: Env, requestId: string): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(BASE)) return null;
  const provider = identityClient(env), path = url.pathname.slice(BASE.length), method = request.method, db = env.DB;
  if (!provider) return failure({ code: "IDENTITY_UNAVAILABLE", message: "身分服務無法使用" }, requestId, 503);
  const gate = await requireIdentity(provider, request);
  if (!gate.ok) return failure({ code: gate.code, message: "請重新登入" }, requestId, gate.status);
  const access = (code: string) => checkModuleAccess(db, gate.principal, code);
  const denied = () => failure({ code: "ACCESS_DENIED", message: "沒有這個財務功能的權限" }, requestId, 403);
  const unsupported = () => failure({ code: "METHOD_NOT_ALLOWED", message: "不支援的操作" }, requestId, 405);
  const now = new Date().toISOString();
  try {
    if (path === "receivables" || path.startsWith("receivables/")) {
      const held = await access("ERP_RECEIVABLE_QUERY");
      if (!held.allowed) return denied();
      const rest = path.slice("receivables".length);
      if (rest === "/refresh") {
        if (method !== "POST") return unsupported();
        const started = await startFinanceRefresh(db, "RECEIVABLE", Date.now(), held.member.id);
        if (started === "OFFLINE") return failure({ code: "ERP_AGENT_OFFLINE", message: "公司電腦的查詢程式沒有連線" }, requestId, 409);
        return success(await readFinanceSync(db, "RECEIVABLE"), requestId, { status: 202 });
      }
      if (method !== "GET") return unsupported();
      if (rest === "/sync") return success(await readFinanceSync(db, "RECEIVABLE"), requestId);
      const code = /^\/customers\/([^/]{1,120})$/.exec(rest);
      if (rest && !code) return failure({ code: "NOT_FOUND", message: "找不到資料" }, requestId, 404);
      const [sync, customers] = await Promise.all([readFinanceSync(db, "RECEIVABLE"), readReceivables(db, code ? decodeURIComponent(code[1]) : null)]);
      return success({ sync, customers }, requestId);
    }
    if (path === "payables" || path.startsWith("payables/")) {
      const held = await access("FINANCE_PAYABLE");
      if (!held.allowed) return denied();
      if (path === "payables") {
        if (method !== "GET") return unsupported();
        const [sync, rows, separate] = await Promise.all([readFinanceSync(db, "PAYABLE"), readPayables(db), readSeparateSuppliers(db)]);
        return success({ sync, rows, separate }, requestId);
      }
      if (path === "payables/sync") return method === "GET" ? success(await readFinanceSync(db, "PAYABLE"), requestId) : unsupported();
      if (method !== "POST") return unsupported();
      if (path === "payables/refresh") {
        const started = await startFinanceRefresh(db, "PAYABLE", Date.now(), held.member.id);
        if (started === "OFFLINE") return failure({ code: "ERP_AGENT_OFFLINE", message: "公司電腦的查詢程式沒有連線" }, requestId, 409);
        if (started === "OUTDATED") return failure({ code: "ERP_AGENT_OUTDATED", message: `公司電腦的查詢程式要更新到 V${PAYABLE_AGENT_VERSION} 以上才能查應付帳款` }, requestId, 409);
        return success(await readFinanceSync(db, "PAYABLE"), requestId, { status: 202 });
      }
      const body = await readJsonObject(request, 400 * 1024), ctx = { actor: held.member.id, now, requestId };
      if (path === "payables/separate") return success(await saveSeparateSuppliers(db, body, ctx), requestId);
      if (path === "payables/marks") await markPayables(db, body, ctx);
      else if (path === "payables/marks/clear") await clearPayableMarks(db, body, ctx);
      else return failure({ code: "NOT_FOUND", message: "找不到資料" }, requestId, 404);
      return success({ rows: await readPayables(db) }, requestId);
    }
    // 財務設定（使用者 2026-12-29）：收款單的單別，有對帳權限的人維護。
    if (path === "document-kinds") {
      const held = await access("FINANCE_RECONCILE");
      if (!held.allowed) return denied();
      if (method === "PUT") return success(await saveDocumentKinds(db, await readJsonObject(request, 32 * 1024), { actor: held.member.id, now, requestId }), requestId);
      return method === "GET" ? success(await readDocumentKinds(db), requestId) : unsupported();
    }
    if (path !== "customers" && path !== "banks" && path !== "receipts" && !path.startsWith("receipts/")) return failure({ code: "NOT_FOUND", message: "找不到資料" }, requestId, 404);
    const [submit, reconcile, receivable] = await Promise.all([access("FINANCE_RECEIPT_NOTICE"), access("FINANCE_RECONCILE"), access("ERP_RECEIVABLE_QUERY")]);
    if (!submit.allowed && !reconcile.allowed) return denied();
    const viewer: ReceiptViewer = { id: submit.member.id, submit: submit.allowed, reconcile: reconcile.allowed, receivable: receivable.allowed };
    const ctx = { viewer, now, requestId };
    if (path === "customers") return method === "GET" ? success(await searchCustomers(db, url.searchParams.get("q") ?? "", now), requestId) : unsupported();
    if (path === "banks") {
      if (method !== "GET") return unsupported();
      const code = url.searchParams.get("bank");
      return success(code === null ? await searchBanks(db) : await searchBranches(db, code, url.searchParams.get("name") ?? ""), requestId);
    }
    if (path === "receipts") {
      if (method === "GET") return success(await listReceipts(db, viewer, url.searchParams.get("scope"),
        optionalDay(url.searchParams.get("from"), "起日"), optionalDay(url.searchParams.get("to"), "迄日")), requestId);
      if (method !== "POST") return unsupported();
      const id = await createReceipt(db, env.ITEM_FILES, await readReceiptForm(request), ctx);
      return success(await readReceipt(db, viewer, id), requestId, { status: 201 });
    }
    const match = /^receipts\/(\d{1,15})(?:\/(actions|seen|photo|bills))?$/.exec(path);
    if (!match) return failure({ code: "NOT_FOUND", message: "找不到資料" }, requestId, 404);
    const id = Number(match[1]);
    if (match[2] === "photo") return method === "GET" ? await receiptPhoto(db, env.ITEM_FILES, viewer, id) : unsupported();
    // 對帳要看得到客戶的結帳單，所以有對帳權限就給，不另外要未收款權限。
    if (match[2] === "bills") return !viewer.reconcile ? denied() : method === "GET" ? success(await receiptBills(db, viewer, id), requestId) : unsupported();
    if (match[2] === "seen") {
      if (method !== "POST") return unsupported();
      await seenReceipt(db, viewer, id);
      return success({ seen: true }, requestId);
    }
    if (match[2] === "actions") {
      if (method !== "POST") return unsupported();
      await actOnReceipt(db, id, await readJsonObject(request, 8192), ctx);
    } else if (method === "PATCH") {
      if (!viewer.submit) return denied();
      await editReceipt(db, env.ITEM_FILES, id, await readReceiptForm(request), ctx);
    } else if (method !== "GET") return unsupported();
    return success(await readReceipt(db, viewer, id), requestId);
  } catch (error) {
    if (error instanceof FinanceError) return failure({ code: error.code, message: error.message }, requestId, error.status);
    if (error instanceof RequestInputError) return failure({ code: "VALIDATION_FAILED", message: "傳送的內容不正確" }, requestId, 400);
    throw error;
  }
}
