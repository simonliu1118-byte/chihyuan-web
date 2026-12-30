import type { ErpSalesOrder } from "../../shared/erp-item-query";
import { lineDifferences, pricesApplied, SALES_ORDER_CONTENT_DAYS, type PriceRequest, type SalesOrderLine, type SalesOrderProblem, type SalesOrderStage, type SalesOrderStatus } from "../../shared/sales-work-order";

/** 依單號讀單據的結果。FAILED 包含查詢程式沒連線、逾時。 */
export type ErpReadOutcome = { status: "DONE" | "NOT_FOUND" | "FAILED"; order: ErpSalesOrder | null; error: string | null };
type Row = { id: number; customer_no: string; status_code: SalesOrderStatus; erp_no: string; lines_json: string | null; price_request_json: string | null; updated_by: number | null };

/**
 * 讀回一張銷貨單之後工單要怎麼變：第一次讀回核對客戶、品項、單位、數量、贈品量，一致才進待核價；之後重新讀取一律以 ERP 為準。
 * 查詢工作沒有對應的工單（一般的單據查詢）就什麼都不做；只多讀一次索引。
 */
export async function settleErpRead(db: D1Database, queryId: string, outcome: ErpReadOutcome, now: string): Promise<D1PreparedStatement[]> {
  const row = await db.prepare("SELECT id,customer_no,status_code,erp_no,lines_json,price_request_json,updated_by FROM sales_work_orders WHERE erp_query_id=?").bind(queryId).first<Row>();
  if (!row) return [];
  const first = row.status_code === "waiting" || row.status_code === "problem";
  const save = (to: SalesOrderStatus, set: { problem?: [SalesOrderProblem, string]; erp?: ErpSalesOrder; dropNo?: boolean; prices?: null }) => {
    const stage: SalesOrderStage = { s: to, at: now, by: row.updated_by };
    return [db.prepare(`UPDATE sales_work_orders SET erp_query_id=NULL,status_code=?1,stages_json=CASE WHEN ?1=status_code THEN stages_json ELSE json_insert(stages_json,'$[#]',json(?2)) END,
        problem_code=?3,problem_text=?4,erp_json=COALESCE(?5,erp_json),erp_no=CASE WHEN ?6=1 THEN NULL ELSE erp_no END,price_request_json=CASE WHEN ?7=1 THEN NULL ELSE price_request_json END,updated_at=?8,revision=revision+1
      WHERE id=?9 AND erp_query_id=?10`)
      .bind(to, JSON.stringify(stage), set.problem?.[0] ?? null, set.problem?.[1].slice(0, 1000) ?? null, set.erp ? JSON.stringify(set.erp) : null, set.dropNo ? 1 : 0, set.prices === null ? 1 : 0, now, row.id, queryId)];
  };
  const stay = first ? "problem" : row.status_code;
  if (outcome.status === "FAILED") return save(stay, { problem: ["READ_FAILED", `${row.erp_no} 讀取失敗：${outcome.error ?? "ERP 讀取失敗"}`] });
  const order = outcome.order;
  if (!order || order.kind !== "銷貨") return save(stay, { problem: ["NOT_FOUND", `ERP 查不到銷貨單 ${row.erp_no}`], dropNo: first });
  if (order.customerCode.trim().toUpperCase() !== row.customer_no.trim().toUpperCase())
    return save(stay, { problem: ["CUSTOMER", `${row.erp_no} 是 ${order.customerCode} ${order.customerName} 的單，客戶不同`], dropNo: first });
  if (first) {
    const differences = lineDifferences(JSON.parse(row.lines_json ?? "[]") as SalesOrderLine[], order);
    return differences.length ? save("problem", { erp: order, problem: ["LINES", differences.join("\n")] }) : save("pricing", { erp: order });
  }
  if (row.status_code === "price_fix") {
    return pricesApplied(JSON.parse(row.price_request_json ?? "[]") as PriceRequest[], order) ? save("printing", { erp: order, prices: null })
      : save("price_fix", { erp: order, problem: ["PRICE", "ERP 的單價和業務要求的還不一樣"] });
  }
  return save(row.status_code, { erp: order });
}

/** 完成滿 10 天清掉原始內容；單號、客戶、負責業務與各階段的人和時間留著。 */
export const clearFinishedContent = (db: D1Database, now: number) => db.prepare(`UPDATE sales_work_orders SET note=NULL,lines_json=NULL,erp_json=NULL,price_request_json=NULL,cancel_reason=NULL,problem_code=NULL,problem_text=NULL
  WHERE finished_at IS NOT NULL AND lines_json IS NOT NULL AND finished_at<?`).bind(new Date(now - SALES_ORDER_CONTENT_DAYS * 86400000).toISOString()).run();

/** 鈴鐺：業務看自己等著確認價格的；出貨作業看等著進 ERP 與要處理的。只讀還沒完成的工單。 */
export interface SalesOrderPending { pricing: string[]; waiting: number; problem: number }
export async function salesOrderPending(db: D1Database, memberId: number, orders: boolean, shipping: boolean): Promise<SalesOrderPending> {
  if (!orders && !shipping) return { pricing: [], waiting: 0, problem: 0 };
  const rows = (await db.prepare(`SELECT status_code s,customer_name name,owner_member_id=?1 OR created_by=?1 mine FROM sales_work_orders
    WHERE finished_at IS NULL AND status_code IN ('waiting','problem','pricing','price_fix','cancelling') ORDER BY id`).bind(memberId).all<{ s: SalesOrderStatus; name: string; mine: number }>()).results;
  return { pricing: orders ? rows.filter(row => row.s === "pricing" && row.mine).map(row => row.name) : [], waiting: shipping ? rows.filter(row => row.s === "waiting").length : 0,
    problem: shipping ? rows.filter(row => row.s !== "waiting" && row.s !== "pricing").length : 0 };
}
