import { AuditService } from "../audit/audit-service";
import type { SupplierOrdering, SupplierOrderingAction } from "../../shared/supplier-erp-sync";

/**
 * 供應商與叫貨廠商（V0.34.43，使用者 2026-12-28）：叫貨的廠商只從供應商加入，一家供應商最多一個。
 * 沒叫過貨可以移除；有叫貨紀錄就不能移除，只能停止叫貨（紀錄保留，可恢復）。
 * 叫貨紀錄＝送出過或作廢的叫貨單，或草稿已有內容；點進去產生的空白草稿不算。商品頁填過這家的廠商品號也算。
 */
const DRAFT_CONTENT = `(length(trim(o.note))>0 OR EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id))`;
const HISTORY = `EXISTS(SELECT 1 FROM ordering_orders o WHERE o.source_id=ordering_sources.id AND (o.status<>'DRAFT' OR ${DRAFT_CONTENT}))
  OR EXISTS(SELECT 1 FROM item_vendor_codes c WHERE c.source_id=ordering_sources.id)`;
const DRAFTS = `EXISTS(SELECT 1 FROM ordering_orders o WHERE o.source_id=ordering_sources.id AND o.status='DRAFT' AND ${DRAFT_CONTENT})`;
const WAITING = `EXISTS(SELECT 1 FROM ordering_orders o JOIN ordering_lines l ON l.order_id=o.id WHERE o.source_id=ordering_sources.id
  AND o.status='SENT' AND l.closed_as IS NULL
  AND (l.quantity IS NULL OR COALESCE((SELECT SUM(rl.quantity) FROM ordering_receipt_lines rl WHERE rl.line_id=l.id),0)<l.quantity))`;
const SOURCE_LIMIT = 100, NAME_LIMIT = 40;

export async function supplierOrdering(db: D1Database, supplierId: number): Promise<SupplierOrdering | null> {
  const row = await db.prepare(`SELECT id,is_active,conditions,(${HISTORY}) history FROM ordering_sources WHERE supplier_id=?`)
    .bind(supplierId).first<{ id: number; is_active: number; conditions: string; history: number }>();
  return row ? { sourceId: row.id, active: !!row.is_active, hasHistory: !!row.history, conditions: row.conditions } : null;
}

/** ERP 簡稱改了，叫貨廠商的名稱跟著改；和別的來源同名時保留原名。 */
export const vendorNameStatement = (db: D1Database, now: string) => db.prepare(`UPDATE OR IGNORE ordering_sources
  SET name=(SELECT substr(trim(s.short_name),1,${NAME_LIMIT}) FROM suppliers s WHERE s.id=ordering_sources.supplier_id),updated_at=?1
  WHERE supplier_id IS NOT NULL AND name<>(SELECT substr(trim(s.short_name),1,${NAME_LIMIT}) FROM suppliers s WHERE s.id=ordering_sources.supplier_id)`).bind(now);

type Refusal = { code: string; message: string; status: number };
const refuse = (message: string, status = 409, code = "SUPPLIER_ORDERING"): Refusal => ({ code, message, status });

export async function changeSupplierOrdering(db: D1Database, supplier: { id: number; supplier_no: string; short_name: string; erp_missing_since: string | null },
  change: SupplierOrderingAction, ctx: { actor: number; now: string; requestId: string }): Promise<Refusal | null> {
  const audit = (action: string) => new AuditService(db).prepareRecord({ entityType: "supplier", entityKey: String(supplier.id),
    action, actorEmployeeId: ctx.actor, requestId: ctx.requestId, after: { supplierNo: supplier.supplier_no } }, { sql: "changes() = 1" });
  const current = await supplierOrdering(db, supplier.id);

  if (change === "add") {
    if (current) return refuse("這家供應商已經是叫貨廠商，請重新載入");
    if (supplier.erp_missing_since) return refuse("ERP 已刪除的供應商不能加入叫貨廠商");
    const count = await db.prepare("SELECT COUNT(*) n FROM ordering_sources").first<{ n: number }>();
    if ((count?.n ?? 0) >= SOURCE_LIMIT) return refuse(`叫貨來源最多 ${SOURCE_LIMIT} 個`);
    // 和現有來源同名時，後面加廠商代號分開。
    const short = supplier.short_name.trim(), tail = `（${supplier.supplier_no}）`;
    const taken = await db.prepare("SELECT 1 FROM ordering_sources WHERE name=?").bind(short.slice(0, NAME_LIMIT)).first();
    const name = taken ? short.slice(0, Math.max(1, NAME_LIMIT - tail.length)) + tail.slice(0, NAME_LIMIT - 1) : short.slice(0, NAME_LIMIT);
    const [result] = await db.batch([
      db.prepare(`INSERT INTO ordering_sources(name,kind,sort_order,created_at,updated_at,supplier_id)
        SELECT ?1,'VENDOR',(SELECT COALESCE(MAX(sort_order),0)+10 FROM ordering_sources),?2,?2,?3 WHERE true ON CONFLICT DO NOTHING`).bind(name, ctx.now, supplier.id),
      audit("supplier.ordering_added"),
    ]);
    return result.meta.changes === 1 ? null : refuse("沒有加入，請重新載入再試");
  }
  if (!current) return refuse("這家供應商不是叫貨廠商，請重新載入");
  if (change === "remove") {
    // 判斷寫在刪除語句裡，同一時間有人寫草稿也不會誤刪。
    const results = await db.batch([
      db.prepare(`DELETE FROM ordering_orders WHERE source_id=?1 AND NOT (SELECT (${HISTORY}) FROM ordering_sources WHERE id=?1)`).bind(current.sourceId),
      db.prepare("DELETE FROM ordering_sources WHERE id=?1 AND supplier_id=?2 AND NOT EXISTS(SELECT 1 FROM ordering_orders WHERE source_id=?1) AND NOT EXISTS(SELECT 1 FROM item_vendor_codes WHERE source_id=?1)").bind(current.sourceId, supplier.id),
      audit("supplier.ordering_removed"),
    ]);
    return results[1].meta.changes === 1 ? null : refuse("已有叫貨紀錄或商品的廠商品號，不能移除");
  }
  const stop = change === "stop";
  const [result] = await db.batch([
    db.prepare(`UPDATE ordering_sources SET is_active=?1,updated_at=?2 WHERE supplier_id=?3 AND is_active<>?1`
      + (stop ? ` AND NOT ${DRAFTS} AND NOT ${WAITING}` : "")).bind(stop ? 0 : 1, ctx.now, supplier.id),
    audit(stop ? "supplier.ordering_stopped" : "supplier.ordering_resumed"),
  ]);
  if (result.meta.changes === 1) return null;
  if (current.active !== stop) return refuse("狀態已變更，請重新載入");
  return refuse("還有未送出的草稿內容或未到貨的品項，處理完才能停止叫貨");
}
