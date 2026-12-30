import type { SalesOrderAccess } from "../../shared/sales-work-order";
import { FinanceError } from "../finance/input";
import { actOnOrder, createOrder, editOrder, readOrder } from "../sales-order/orders";

/** 銷售工單：用隔離的 D1 確認重複送出、舊版本與不合法的操作都不會寫入。不接觸真的 ERP。 */
export async function acceptSalesOrderStaleAudit(db: D1Database, customerId: number, itemId: number): Promise<void> {
  const who: SalesOrderAccess = { memberId: 1, admin: true, orders: true, shipping: true }, now = "2026-10-02T08:00:00.000Z", ctx = { who, now, requestId: "acceptance" };
  const item = await db.prepare("SELECT item_no,base_unit FROM items WHERE id=?").bind(itemId).first<{ item_no: string; base_unit: string }>();
  if (!item) throw new Error("ACCEPT_SALES_ITEM_MISSING");
  const input = { customerId, documentDate: null, invoiceKind: "GENERAL", hidePrice: false, note: "", lines: [{ itemNo: item.item_no, quantity: 2, gift: 1, unit: item.base_unit, price: null }] };
  const snapshot = async () => JSON.stringify((await db.batch([db.prepare("SELECT * FROM sales_work_orders ORDER BY id"), db.prepare("SELECT * FROM audit_events WHERE entity_type='sales_work_order' ORDER BY id"), db.prepare("SELECT * FROM erp_item_queries ORDER BY id")])).map(row => row.results));
  async function rejected(code: string, operation: () => Promise<unknown>) {
    const before = await snapshot();
    let caught = false;
    try { await operation(); } catch (error) { if (!(error instanceof FinanceError) || error.code !== code) throw error; caught = true; }
    if (!caught || await snapshot() !== before) throw new Error("ACCEPT_SALES_" + code);
  }
  const id = await createOrder(db, { ...input, requestKey: "ACC-SALES-STALE-1" }, ctx), before = await snapshot();
  if (await createOrder(db, { ...input, requestKey: "ACC-SALES-STALE-1" }, ctx) !== id || await snapshot() !== before) throw new Error("ACCEPT_SALES_DUPLICATE_SUBMIT");
  await editOrder(db, id, { ...input, note: "isolated", revision: 1 }, ctx);
  await rejected("VERSION_CONFLICT", () => editOrder(db, id, { ...input, revision: 1 }, ctx));
  await rejected("VERSION_CONFLICT", () => actOnOrder(db, id, { action: "cancel", reason: "isolated", revision: 1 }, ctx));
  await rejected("ORDER_STATE", () => actOnOrder(db, id, { action: "confirm", revision: 2 }, ctx));
  await rejected("ACCESS_DENIED", () => actOnOrder(db, id, { action: "erpNo", erpNo: "230X-20261002001", revision: 2 }, { ...ctx, who: { ...who, admin: false, shipping: false } }));
  await actOnOrder(db, id, { action: "cancel", reason: "isolated", revision: 2 }, ctx);
  await rejected("ORDER_STATE", () => editOrder(db, id, { ...input, revision: 3 }, ctx));
  const detail = await readOrder(db, id, who, now);
  if (detail.status !== "voided" || detail.stages.length !== 2 || detail.actions.length) throw new Error("ACCEPT_SALES_FINAL_STATE");
}
