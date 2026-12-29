import { ERP_MISSING_LIMIT, type ErpMissingDecision, type ErpMissingEntity, type ErpMissingRow } from "../../shared/erp-missing";

const SOURCES: Record<ErpMissingEntity, { table: string; audit: string; off: string }> = {
  ITEM: { table: "items", audit: "item", off: "is_active=0," },
  CUSTOMER: { table: "customers", audit: "customer", off: "" },
  SUPPLIER: { table: "suppliers", audit: "supplier", off: "" },
};

/** ERP 又查得到：不用再確認。這批都沒有待確認時不寫入。 */
export const foundAgainStatement = (db: D1Database, entity: ErpMissingEntity, ids: readonly number[]) =>
  db.prepare("DELETE FROM erp_missing_reviews WHERE entity=?1 AND record_id IN (SELECT value FROM json_each(?2))").bind(entity, JSON.stringify(ids));

/** 待確認的在前，再來是已保留的。 */
export async function listErpMissing(db: D1Database): Promise<ErpMissingRow[]> {
  const rows = (await db.prepare(`SELECT r.entity,r.record_id id,r.missing_since,r.decision,COALESCE(i.item_no,c.customer_no,s.supplier_no,'') code,
      COALESCE(i.name,c.short_name,s.short_name,'') name FROM erp_missing_reviews r
    LEFT JOIN items i ON r.entity='ITEM' AND i.id=r.record_id LEFT JOIN customers c ON r.entity='CUSTOMER' AND c.id=r.record_id
    LEFT JOIN suppliers s ON r.entity='SUPPLIER' AND s.id=r.record_id
    ORDER BY r.decision IS NOT NULL,r.entity='SUPPLIER',r.entity='CUSTOMER',code LIMIT ${ERP_MISSING_LIMIT}`)
    .all<{ entity: ErpMissingEntity; id: number; missing_since: string; decision: string | null; code: string; name: string }>()).results;
  return rows.map(row => ({ entity: row.entity, id: row.id, code: row.code, name: row.name, missingSince: row.missing_since, kept: row.decision === "KEEP" }));
}
export async function erpMissingPending(db: D1Database, allowed: boolean): Promise<number> {
  return allowed ? (await db.prepare("SELECT COUNT(*) n FROM erp_missing_reviews WHERE decision IS NULL").first<{ n: number }>())?.n ?? 0 : 0;
}

/** 只處理還在清單上的；ERP 剛好又查到、或別人已處理的自動略過。 */
export async function decideErpMissing(db: D1Database, decision: ErpMissingDecision, rows: readonly { entity: ErpMissingEntity; id: number }[],
  context: { actor: number; now: string; requestId: string }): Promise<void> {
  const wanted = new Set(rows.map(row => row.entity + row.id));
  const picked = (await listErpMissing(db)).filter(row => wanted.has(row.entity + row.id) && !(decision === "KEEP" && row.kept));
  const statements: D1PreparedStatement[] = [];
  for (const entity of Object.keys(SOURCES) as ErpMissingEntity[]) {
    const mine = picked.filter(row => row.entity === entity), source = SOURCES[entity], ids = JSON.stringify(mine.map(row => row.id));
    if (!mine.length) continue;
    const still = "id IN (SELECT record_id FROM erp_missing_reviews WHERE entity=?1 AND record_id IN (SELECT value FROM json_each(?2)))";
    statements.push(decision === "KEEP"
      ? db.prepare(`UPDATE erp_missing_reviews SET decision='KEEP',decided_at=?3,decided_by=?4 WHERE entity=?1 AND record_id IN (SELECT value FROM json_each(?2))`)
        .bind(entity, ids, context.now, context.actor)
      : db.prepare(`UPDATE ${source.table} SET erp_missing_since=?3,${source.off}revision=revision+1,updated_at=?3,updated_by=?4 WHERE erp_missing_since IS NULL AND ${still}`)
        .bind(entity, ids, context.now, context.actor));
    // 一次處理多筆時每筆各留一筆異動，查那個商品或客戶時才看得到。
    statements.push(db.prepare(`INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,request_id)
      SELECT ?1,CAST(value AS TEXT),?2,?3,?4,?5 FROM json_each(?6)`)
      .bind(source.audit, `${source.audit}.${decision === "KEEP" ? "erp_missing_kept" : "erp_missing_deleted"}`, context.actor, context.now, context.requestId, ids));
    if (decision === "DELETED") statements.push(foundAgainStatement(db, entity, mine.map(row => row.id)));
  }
  if (statements.length) await db.batch(statements);
}
