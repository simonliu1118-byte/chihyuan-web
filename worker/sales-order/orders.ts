import { compareCustomers, customerListRow, filterCustomers } from "../../shared/customer-list";
import type { ErpSalesOrder } from "../../shared/erp-item-query";
import { erpNumber } from "../../shared/erp-sales-links";
import {
  BATCH_ACTIONS, INVOICE_KINDS, isFinished, priceTaxLabel, SALES_ORDER_MAX_LINES, SALES_ORDER_NOTE_LIMIT, SALES_ORDER_REASON_LIMIT, SALES_ORDER_STATUSES, salesOrderActions, salesOrderErpNo, undoTarget,
  type InvoiceKind, type PriceRequest, type SalesOrderAccess, type SalesOrderAction, type SalesOrderBatchAction, type SalesOrderCustomer, type SalesOrderCustomerInfo, type SalesOrderDesk, type SalesOrderDetail,
  type SalesOrderLine, type SalesOrderLineInput, type SalesOrderListPage, type SalesOrderProblem, type SalesOrderStage, type SalesOrderStatus, type SalesOrderSummary,
} from "../../shared/sales-work-order";
import { AuditService } from "../audit/audit-service";
import { ERP_QUEUE_WAIT_MS } from "../erp/full-sync-first";
import { FinanceError as SalesOrderError, oneOf, optionalDay, text } from "../finance/input";
import { readSnapshotRows } from "../lists/list-snapshot";
import { nextEntityIdSql } from "../persistence/entity-id";
import { withItemInfo } from "./order-items";
import { readClock, readSettings } from "./settings";

interface Context { who: SalesOrderAccess; now: string; requestId: string }
type Row = {
  id: number; customer_no: string; customer_name: string; owner_member_id: number; owner_name: string; document_date: string | null; invoice_kind: InvoiceKind; hide_price: number; status_code: SalesOrderStatus;
  erp_no: string | null; stock_short: number; problem_code: SalesOrderProblem | null; problem_text: string | null; note: string | null; price_request_json: string | null; cancel_reason: string | null;
  stages_json: string; erp_query_id: string | null; finished_at: string | null; created_at: string; created_by: number; revision: number;
  total: string | null; erp_date: string | null; first_item: string | null; line_count: number | null; has_content: number;
};
/** 清單不帶整份明細，只帶第一個品名、品項數與合計。 */
const select = (extra = "") => `SELECT o.id,o.customer_no,o.customer_name,o.owner_member_id,COALESCE(m.display_name,m.employee_no,'') owner_name,o.document_date,o.invoice_kind,o.hide_price,o.status_code,o.erp_no,o.stock_short,
    o.problem_code,o.problem_text,o.note,o.price_request_json,o.cancel_reason,o.stages_json,o.erp_query_id,o.finished_at,o.created_at,o.created_by,o.revision,
    json_extract(o.erp_json,'$.total') total,json_extract(o.erp_json,'$.date') erp_date,json_extract(o.lines_json,'$[0].name') first_item,json_array_length(o.lines_json) line_count,o.lines_json IS NOT NULL has_content${extra}
  FROM sales_work_orders o LEFT JOIN app_members m ON m.id=o.owner_member_id`;
const PAGE = 50, SEARCH_DAYS = 90;
const missing = () => new SalesOrderError("找不到這張工單", "NOT_FOUND", 404);
const conflict = () => new SalesOrderError("這張工單剛被更新過，請重新整理", "VERSION_CONFLICT", 409);
const stateError = () => new SalesOrderError("目前的狀態不能做這個操作，請重新整理", "ORDER_STATE", 409);

const view = (row: Row): SalesOrderSummary => ({
  id: row.id, customerNo: row.customer_no, customerName: row.customer_name, ownerId: row.owner_member_id, ownerName: row.owner_name, status: row.status_code, erpNo: row.erp_no, documentDate: row.document_date,
  createdAt: row.created_at, finishedAt: row.finished_at, stockShort: row.stock_short === 1, invoiceKind: row.invoice_kind, hidePrice: row.hide_price === 1, note: row.note ?? "",
  problemCode: row.problem_code, problemText: row.problem_text ?? "", cancelReason: row.cancel_reason ?? "", reading: row.erp_query_id !== null, stages: JSON.parse(row.stages_json) as SalesOrderStage[], revision: row.revision,
  total: row.total ?? "", erpDate: row.erp_date ?? "", firstItem: row.first_item ?? "", lineCount: row.line_count ?? 0, priceRequests: row.price_request_json ? JSON.parse(row.price_request_json) as PriceRequest[] : [],
});
const can = (row: Row, who: SalesOrderAccess, action: SalesOrderAction | "edit") => {
  const order = view(row);
  return salesOrderActions({ ...order, createdById: row.created_by, hasContent: row.has_content === 1 }, who).has(action);
};

// ───── 讀取 ─────

/** 第一頁：所有還沒完成的，加上最近完成的 50 張；之後往下捲才讀更早完成的。沒給期間時，搜尋與「我的工單」只往回找 90 天，不掃全部歷史。 */
export async function listOrders(db: D1Database, who: SalesOrderAccess, params: URLSearchParams, now: string): Promise<SalesOrderListPage> {
  const q = text(params.get("q"), "搜尋文字", 60), from = optionalDay(params.get("from"), "起日"), to = optionalDay(params.get("to"), "迄日"), mine = params.get("scope") !== "all";
  const statuses = params.getAll("status").map(value => oneOf(value, SALES_ORDER_STATUSES, "狀態"));
  const where: string[] = [], binds: (string | number)[] = [];
  if (mine) { where.push("(o.owner_member_id=? OR o.created_by=?)"); binds.push(who.memberId, who.memberId); }
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, match => "\\" + match)}%`;
    where.push(`(o.customer_no LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\' OR o.erp_no LIKE ? ESCAPE '\\'
      OR EXISTS(SELECT 1 FROM json_each(o.lines_json) j WHERE j.value->>'$.name' LIKE ? ESCAPE '\\' OR j.value->>'$.itemNo' LIKE ? ESCAPE '\\'))`);
    binds.push(like, like, like, like, like);
  }
  if (statuses.length) { where.push(`o.status_code IN (${statuses.map(() => "?").join(",")})`); binds.push(...statuses); }
  // 期間是台灣日期的送出日。
  if (from) { where.push("o.created_at>=?"); binds.push(new Date(from + "T00:00:00+08:00").toISOString()); }
  if (to) { where.push("o.created_at<?"); binds.push(new Date(Date.parse(to + "T00:00:00+08:00") + 86400000).toISOString()); }
  const and = where.map(sql => " AND " + sql).join(""), cursor = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\|(\d{1,15})$/.exec(params.get("cursor") ?? "");
  const open = !cursor && (!statuses.length || statuses.some(status => !isFinished(status)))
    ? (await db.prepare(`${select()} WHERE o.finished_at IS NULL${and} ORDER BY o.created_at DESC,o.id DESC LIMIT 500`).bind(...binds).all<Row>()).results : [];
  const floor = from ? new Date(from + "T00:00:00+08:00").toISOString() : mine || q || statuses.length || to ? new Date(Date.parse(now) - SEARCH_DAYS * 86400000).toISOString() : null;
  const finished = !statuses.length || statuses.some(isFinished)
    ? (await db.prepare(`${select()} WHERE o.finished_at IS NOT NULL${floor ? " AND o.finished_at>=?" : ""}${cursor ? " AND (o.finished_at<? OR (o.finished_at=? AND o.id<?))" : ""}${and}
        ORDER BY o.finished_at DESC,o.id DESC LIMIT ${PAGE + 1}`).bind(...(floor ? [floor] : []), ...(cursor ? [cursor[1]!, cursor[1]!, Number(cursor[2])] : []), ...binds).all<Row>()).results : [];
  const rows = [...open, ...finished.slice(0, PAGE)], last = finished.length > PAGE ? finished[PAGE - 1]! : null;
  return { rows: rows.map(view), nextCursor: last ? `${last.finished_at}|${last.id}` : null, clock: await readClock(db, earliest(rows, now), now),
    searchedFrom: !from && floor && !last ? new Date(Date.parse(floor) + 8 * 3600000).toISOString().slice(0, 10) : null };
}
const earliest = (rows: readonly Row[], now: string) => rows.reduce((at, row) => row.created_at < at ? row.created_at : at, now);

/** 出貨作業：所有還沒完成、需要內勤的工單；分段與搜尋都在畫面上做。 */
export async function readDesk(db: D1Database, now: string): Promise<SalesOrderDesk> {
  const [{ settings }, found] = await Promise.all([readSettings(db),
    db.prepare(`${select()} WHERE o.finished_at IS NULL AND o.status_code IN ('waiting','problem','price_fix','cancelling','printing','picking','ready') ORDER BY o.created_at,o.id LIMIT 500`).all<Row>()]);
  return { rows: found.results.map(view), clock: await readClock(db, earliest(found.results, now), now, settings), documentKind: settings.documentKind };
}

async function find(db: D1Database, id: number): Promise<Row> {
  const row = await db.prepare(`${select()} WHERE o.id=?`).bind(id).first<Row>();
  if (!row) throw missing();
  return row;
}
export const readingQuery = async (db: D1Database, id: number) =>
  (await db.prepare("SELECT erp_query_id FROM sales_work_orders WHERE id=?").bind(id).first<{ erp_query_id: string | null }>())?.erp_query_id ?? null;

export async function readOrder(db: D1Database, id: number, who: SalesOrderAccess, now: string): Promise<SalesOrderDetail> {
  const row = await db.prepare(select(`,o.lines_json,o.erp_json,o.customer_id,(SELECT c.erp_profile_json->>'$.fields."課稅別"' FROM customers c WHERE c.id=o.customer_id) customer_tax`) + " WHERE o.id=?")
    .bind(id).first<Row & { lines_json: string | null; erp_json: string | null; customer_id: number; customer_tax: string | null }>();
  if (!row) throw missing();
  const order = view(row), ids = [...new Set([row.created_by, ...order.stages.flatMap(stage => stage.by ?? [])])];
  const members = (await db.prepare("SELECT id,COALESCE(display_name,employee_no,'') name FROM app_members WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<{ id: number; name: string }>()).results;
  const people = Object.fromEntries(members.map(member => [member.id, member.name])), erp = row.erp_json ? JSON.parse(row.erp_json) as ErpSalesOrder : null;
  return { ...order, lines: row.lines_json ? JSON.parse(row.lines_json) as SalesOrderLine[] : null, erp, customerId: row.customer_id, priceTax: priceTaxLabel(erp?.taxType || row.customer_tax), createdById: row.created_by,
    createdByName: people[row.created_by] ?? "", people, clock: await readClock(db, row.created_at, now),
    actions: [...salesOrderActions({ ...order, createdById: row.created_by, hasContent: row.has_content === 1 }, who)] };
}

/** 只列有 ERP 客戶代號的客戶；查整理好的清單，不掃客戶表。 */
export async function searchOrderCustomers(db: D1Database, query: unknown, now: string): Promise<SalesOrderCustomer[]> {
  const q = text(query, "搜尋文字", 60);
  if (!q) return [];
  return filterCustomers((await readSnapshotRows(db, "customers", now)).map(customerListRow), { q, categoryIds: [], regionIds: [], statusIds: [], ownerIds: [], erpDeleted: false, hasCode: "yes" })
    .sort(compareCustomers).slice(0, 20).map(row => ({ id: row.id, customerNo: row.customerNo!, shortName: row.shortName }));
}
type CustomerRow = { id: number; customer_no: string | null; short_name: string; owner_employee_id: number | null; owner_name: string | null; tax: string | null };
const readCustomer = (db: D1Database, id: unknown) => Number.isSafeInteger(id) ? db.prepare(`SELECT c.id,c.customer_no,c.short_name,c.owner_employee_id,COALESCE(m.display_name,m.employee_no) owner_name,c.erp_profile_json->>'$.fields."課稅別"' tax
  FROM customers c LEFT JOIN app_members m ON m.id=c.owner_employee_id WHERE c.id=? AND c.erp_missing_since IS NULL`).bind(id).first<CustomerRow>() : null;
/** 客戶的負責業務（沒有就是打單的人）與單價含稅或未稅。 */
export async function orderCustomerInfo(db: D1Database, id: number, who: SalesOrderAccess): Promise<SalesOrderCustomerInfo> {
  const row = await readCustomer(db, id);
  if (!row) throw new SalesOrderError("找不到這個客戶", "NOT_FOUND", 404);
  const self = row.owner_name === null ? await db.prepare("SELECT COALESCE(display_name,employee_no,'') name FROM app_members WHERE id=?").bind(who.memberId).first<{ name: string }>() : null;
  return { ownerName: row.owner_name ?? self?.name ?? "", priceTax: priceTaxLabel(row.tax) };
}

// ───── 打單 ─────

function amount(value: unknown, label: string, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max || Math.abs(value * 10000 - Math.round(value * 10000)) > 1e-4) throw new SalesOrderError(label + "不正確");
  return value;
}
function lineInput(value: unknown): SalesOrderLineInput[] {
  if (!Array.isArray(value) || !value.length) throw new SalesOrderError("請至少填一項商品");
  if (value.length > SALES_ORDER_MAX_LINES) throw new SalesOrderError(`一張工單最多 ${SALES_ORDER_MAX_LINES} 項`);
  return value.map((raw, index) => {
    const row = (raw ?? {}) as Record<string, unknown>, at = `第 ${index + 1} 列`;
    const line = { itemNo: text(row.itemNo, at + "品號", 40, true), quantity: amount(row.quantity ?? 0, at + "數量", 999999), gift: amount(row.gift ?? 0, at + "贈品量", 999999), unit: text(row.unit, at + "單位", 20, true),
      price: row.price === null || row.price === undefined ? null : amount(row.price, at + "單價", 9999999) };
    if (!line.quantity && !line.gift) throw new SalesOrderError(at + "請填數量或贈品量");
    return line;
  });
}
async function fields(db: D1Database, body: Record<string, unknown>, who: SalesOrderAccess) {
  const customer = await readCustomer(db, body.customerId);
  if (!customer) throw new SalesOrderError("請選擇客戶");
  if (!customer.customer_no) throw new SalesOrderError("這個客戶還沒有 ERP 客戶代號，不能打銷售工單");
  const lines = await withItemInfo(db, lineInput(body.lines));
  return { customerId: customer.id, customerNo: customer.customer_no, customerName: customer.short_name, owner: customer.owner_employee_id ?? who.memberId, documentDate: optionalDay(body.documentDate, "單據日期"),
    invoiceKind: oneOf(body.invoiceKind, INVOICE_KINDS.map(kind => kind.value), "發票"), hidePrice: body.hidePrice === true ? 1 : 0, note: text(body.note, "備註", SALES_ORDER_NOTE_LIMIT), lines, short: lines.some(line => line.short) ? 1 : 0 };
}
/** 異動紀錄只記做了什麼，不記明細與價格（內容完成 10 天後要真的清掉）。 */
const audit = (db: D1Database, id: number, action: string, ctx: Context, from: SalesOrderStatus | null, to: SalesOrderStatus, metadata?: Record<string, unknown>) => new AuditService(db).prepareRecord({
  entityType: "sales_work_order", entityKey: String(id), action: "sales_work_order." + action, actorEmployeeId: ctx.who.memberId, occurredAt: ctx.now, requestId: ctx.requestId, statusFrom: from, statusTo: to, metadata: metadata ?? null }, { sql: "changes()=1" });

export async function createOrder(db: D1Database, body: Record<string, unknown>, ctx: Context): Promise<number> {
  const key = text(body.requestKey, "送出編號", 80, true);
  if (key.length < 8) throw new SalesOrderError("送出編號不正確");
  const sent = async () => {
    const row = await db.prepare("SELECT id,created_by FROM sales_work_orders WHERE request_key=?").bind(key).first<{ id: number; created_by: number }>();
    if (row && row.created_by !== ctx.who.memberId) throw conflict();
    return row?.id ?? null;
  };
  // 網路慢重按送出：同一個送出編號就是同一張。
  const again = await sent();
  if (again) return again;
  const f = await fields(db, body, ctx.who), stage: SalesOrderStage = { s: "waiting", at: ctx.now, by: ctx.who.memberId };
  const made = (await db.prepare(`INSERT INTO sales_work_orders(id,request_key,customer_id,customer_no,customer_name,owner_member_id,document_date,invoice_kind,hide_price,status_code,stock_short,note,lines_json,stages_json,created_at,created_by,updated_at,updated_by)
    VALUES(${nextEntityIdSql("sales_work_orders")},?1,?2,?3,?4,?5,?6,?7,?8,'waiting',?9,?10,?11,?12,?13,?14,?13,?14) ON CONFLICT(request_key) DO NOTHING RETURNING id`)
    .bind(key, f.customerId, f.customerNo, f.customerName, f.owner, f.documentDate, f.invoiceKind, f.hidePrice, f.short, f.note, JSON.stringify(f.lines), JSON.stringify([stage]), ctx.now, ctx.who.memberId).all<{ id: number }>()).results[0];
  if (!made) return (await sent())!;
  await new AuditService(db).record({ entityType: "sales_work_order", entityKey: String(made.id), action: "sales_work_order.created", actorEmployeeId: ctx.who.memberId, occurredAt: ctx.now, requestId: ctx.requestId, statusTo: "waiting" });
  return made.id;
}
/** 內勤還沒輸入 ERP 之前可以改。 */
export async function editOrder(db: D1Database, id: number, body: Record<string, unknown>, ctx: Context) {
  const old = await find(db, id);
  if (!can(old, ctx.who, "edit")) throw old.status_code === "waiting" ? new SalesOrderError("只有負責業務或打單的人可以修改", "ACCESS_DENIED", 403) : new SalesOrderError("已經輸入 ERP 的工單不能修改", "ORDER_STATE", 409);
  if (old.revision !== body.revision) throw conflict();
  const f = await fields(db, body, ctx.who);
  const result = await db.batch([
    db.prepare(`UPDATE sales_work_orders SET customer_id=?1,customer_no=?2,customer_name=?3,owner_member_id=?4,document_date=?5,invoice_kind=?6,hide_price=?7,stock_short=?8,note=?9,lines_json=?10,updated_at=?11,updated_by=?12,revision=revision+1
      WHERE id=?13 AND revision=?14 AND status_code='waiting' AND erp_query_id IS NULL`)
      .bind(f.customerId, f.customerNo, f.customerName, f.owner, f.documentDate, f.invoiceKind, f.hidePrice, f.short, f.note, JSON.stringify(f.lines), ctx.now, ctx.who.memberId, id, old.revision),
    audit(db, id, "updated", ctx, "waiting", "waiting"),
  ]);
  if (result[0]!.meta.changes !== 1) throw conflict();
}

// ───── 流程 ─────

type Extra = Partial<Record<"price_request_json" | "cancel_reason" | "problem_code" | "problem_text", string | null>>;
/** 換到下一個狀態並記下時間與人；版本或狀態不同就不動。 */
function move(db: D1Database, row: Row, to: SalesOrderStatus, action: string, ctx: Context, extra: Extra = {}) {
  // 取消後又不取消，要回到原本的問題說明。
  const keep = to === "cancelling" || row.status_code === "cancelling" && !isFinished(to);
  const set = Object.entries({ ...(keep ? {} : { problem_code: null, problem_text: null }), ...extra }), stage: SalesOrderStage = { s: to, at: ctx.now, by: ctx.who.memberId };
  return [
    db.prepare(`UPDATE sales_work_orders SET status_code=?,stages_json=json_insert(stages_json,'$[#]',json(?)),finished_at=?,updated_at=?,updated_by=?,revision=revision+1,${set.map(([name]) => name + "=?").join(",")}
      WHERE id=? AND revision=? AND status_code=? AND erp_query_id IS NULL`)
      .bind(to, JSON.stringify(stage), isFinished(to) ? ctx.now : null, ctx.now, ctx.who.memberId, ...set.map(([, value]) => value), row.id, row.revision, row.status_code),
    audit(db, row.id, action, ctx, row.status_code, to),
  ];
}
async function run(db: D1Database, statements: D1PreparedStatement[]) {
  if ((await db.batch(statements))[0]!.meta.changes !== 1) throw conflict();
}

/** 排一筆「依單號讀單據」；讀完由 settleErpRead 接手。查詢程式現有版本就支援。 */
function queueRead(db: D1Database, row: Row, erpNo: string, action: string, ctx: Context) {
  const query = crypto.randomUUID();
  return [
    db.prepare(`UPDATE sales_work_orders SET erp_no=?1,erp_query_id=?2,problem_text=CASE WHEN status_code='problem' THEN problem_text END,updated_at=?3,updated_by=?4,revision=revision+1
      WHERE id=?5 AND revision=?6 AND erp_query_id IS NULL`).bind(erpNo, query, ctx.now, ctx.who.memberId, row.id, row.revision),
    audit(db, row.id, action, ctx, row.status_code, row.status_code, { erpNo }),
    db.prepare(`INSERT INTO erp_item_queries(id,owner_member_id,item_no,query_type,target_code,status,created_at,expires_at,not_before)
      SELECT ?1,?2,'ORDER','ORDER',?3,'QUEUED',?4,?5,(SELECT hold_until FROM erp_item_agent_control WHERE id=1 AND hold_until>?4) WHERE EXISTS(SELECT 1 FROM sales_work_orders WHERE erp_query_id=?1)`)
      .bind(query, ctx.who.memberId, erpNo, ctx.now, new Date(Date.parse(ctx.now) + ERP_QUEUE_WAIT_MS).toISOString()),
  ];
}
async function priceRequests(db: D1Database, row: Row, value: unknown): Promise<PriceRequest[]> {
  const erp = JSON.parse((await db.prepare("SELECT erp_json FROM sales_work_orders WHERE id=?").bind(row.id).first<{ erp_json: string }>())!.erp_json) as ErpSalesOrder;
  if (!Array.isArray(value)) throw new SalesOrderError("請填要改的單價");
  const out = value.map((raw): PriceRequest => {
    const { line, price } = (raw ?? {}) as { line?: unknown; price?: unknown }, target = Number.isInteger(line) ? erp.lines[line as number] : undefined;
    if (!target) throw new SalesOrderError("明細已經更新，請重新整理", "VERSION_CONFLICT", 409);
    return { line: line as number, itemCode: target.itemCode.trim(), from: erpNumber(target.unitPrice), to: amount(price, target.itemName + "單價", 9999999) };
  }).filter(request => request.from !== request.to);
  if (!out.length) throw new SalesOrderError("沒有要改的單價");
  return out;
}
const DENIED: Partial<Record<SalesOrderAction, string>> = { confirm: "只有負責業務或打單的人可以確認價格", requestPrice: "只有負責業務或打單的人可以改價", cancel: "只有負責業務或打單的人可以取消" };

export async function actOnOrder(db: D1Database, id: number, body: Record<string, unknown>, ctx: Context) {
  const action = oneOf(body.action, ["confirm", "requestPrice", "withdrawPrice", "cancel", "undo", "acceptErp", "erpNo", "reread", "printed", "ready", "sent", "shipped", "voided"] as const, "操作");
  const row = await find(db, id);
  if (row.revision !== body.revision) throw conflict();
  if (row.erp_query_id) throw new SalesOrderError("正在讀取 ERP，請稍候", "ORDER_READING", 409);
  if (!can(row, ctx.who, action)) {
    // 狀態可以做、只是這個人不行，才說沒有權限。
    if (can(row, { memberId: -1, admin: true, orders: true, shipping: true }, action)) throw new SalesOrderError(DENIED[action] ?? "沒有出貨作業的權限", "ACCESS_DENIED", 403);
    throw stateError();
  }
  const go = (to: SalesOrderStatus, extra?: Extra) => run(db, move(db, row, to, action.replace(/[A-Z]/g, letter => "_" + letter.toLowerCase()), ctx, extra));
  switch (action) {
    case "confirm": return go("printing");
    case "requestPrice": return go("price_fix", { price_request_json: JSON.stringify(await priceRequests(db, row, body.prices)) });
    case "withdrawPrice": return go("pricing", { price_request_json: null });
    case "acceptErp": return go("pricing");
    case "voided": return go("voided");
    // 還沒進 ERP 的直接作廢；已有單號的要內勤先在 ERP 作廢。
    case "cancel": return go(row.erp_no ? "cancelling" : "voided", { cancel_reason: text(body.reason, "取消原因", SALES_ORDER_REASON_LIMIT, true) });
    case "undo": return go(undoTarget(row.status_code, JSON.parse(row.stages_json) as SalesOrderStage[])!, { cancel_reason: null });
    case "erpNo": {
      const { settings } = await readSettings(db), erpNo = salesOrderErpNo(text(body.erpNo, "銷貨單號", 40, true), settings.documentKind);
      if (!erpNo) throw new SalesOrderError("銷貨單號不正確，請填 23 開頭的單別加單號");
      const used = await db.prepare("SELECT customer_name FROM sales_work_orders WHERE erp_no=? AND status_code<>'voided' AND id<>?").bind(erpNo, id).first<{ customer_name: string }>();
      if (used) throw new SalesOrderError(`這個單號已經用在 ${used.customer_name} 的工單`, "ERP_NO_USED", 409);
      try { return await run(db, queueRead(db, row, erpNo, "erp_no", ctx)); }
      catch (error) { if (/UNIQUE constraint/i.test(String((error as Error)?.message))) throw new SalesOrderError("這個單號剛被用在另一張工單", "ERP_NO_USED", 409); throw error; }
    }
    case "reread": return run(db, queueRead(db, row, row.erp_no!, "reread", ctx));
    default: return go(BATCH_ACTIONS[action].to);
  }
}

/** 出貨作業勾選多張一次按。別人先按過或已更新的略過，回報幾張沒做。 */
export async function batchAct(db: D1Database, body: Record<string, unknown>, ctx: Context): Promise<{ done: number; skipped: number }> {
  const action: SalesOrderBatchAction = oneOf(body.action, ["printed", "ready", "sent", "shipped"] as const, "操作"), wanted = body.orders;
  if (!Array.isArray(wanted) || !wanted.length || wanted.length > 100) throw new SalesOrderError("請勾選 1～100 張工單");
  const revisions = new Map((wanted as { id: number; revision: number }[]).map(row => [row?.id, row?.revision]));
  const rows = (await db.prepare(`${select()} WHERE o.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...revisions.keys()])).all<Row>()).results
    .filter(row => revisions.get(row.id) === row.revision && can(row, ctx.who, action));
  const results = rows.length ? await db.batch(rows.flatMap(row => move(db, row, BATCH_ACTIONS[action].to, action, ctx))) : [];
  const done = rows.filter((_, index) => results[index * 2]!.meta.changes === 1).length;
  return { done, skipped: revisions.size - done };
}
